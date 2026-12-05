// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { ISystemContract } from "@reactive/interfaces/ISystemContract.sol";
import { IReactive } from "@reactive/interfaces/IReactive.sol";
import { AbstractPayer } from "@reactive/base/AbstractPayer.sol";
import { AbstractCallback } from "@reactive/base/AbstractCallback.sol";
import { ICallbackProxy } from "../src/interfaces/ICallbackProxy.sol";
import { ILendingAdapter } from "../src/interfaces/ILendingAdapter.sol";
import { IAggregatorV3 } from "../src/interfaces/IAggregatorV3.sol";
import { PriceOracleAdapter } from "../src/destination/PriceOracleAdapter.sol";
import { YieldVault } from "../src/destination/YieldVault.sol";
import { LendingMarket } from "../src/destination/LendingMarket.sol";
import { BufferVault } from "../src/destination/BufferVault.sol";
import { BufferReactive } from "../src/reactive/BufferReactive.sol";

contract MockERC20 is ERC20 {
    uint8 private immutable _decimals;

    constructor(string memory name_, string memory symbol_, uint8 decimals_) ERC20(name_, symbol_) {
        _decimals = decimals_;
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract MockAggregatorV3 is IAggregatorV3 {
    int256 public answer;
    uint256 public updatedAt;

    constructor(int256 initialAnswer) {
        answer = initialAnswer;
        updatedAt = block.timestamp;
    }

    function setPrice(int256 newAnswer) external {
        answer = newAnswer;
        updatedAt = block.timestamp;
    }

    function decimals() external pure override returns (uint8) {
        return 8;
    }

    function latestRoundData() external view override returns (uint80, int256, uint256, uint256, uint80) {
        return (1, answer, updatedAt, updatedAt, 1);
    }
}

contract MockCallbackProxy is ICallbackProxy {
    mapping(address => uint256) public reserves;

    receive() external payable override {}

    function depositTo(address receiver) external payable override {
        reserves[receiver] += msg.value;
    }

    function debt(address) external pure override returns (uint256) {
        return 0;
    }

    function deliver(
        address reactiveSender,
        address recipient,
        bytes memory payload
    ) external returns (bool success, bytes memory ret) {
        // Overwrite the first ABI word (bytes 4..36) with reactiveSender, matching Reactive Callback Proxy.
        bytes memory patched = new bytes(payload.length);
        for (uint256 i = 0; i < payload.length; i++) {
            patched[i] = payload[i];
        }
        bytes32 paddedSender = bytes32(uint256(uint160(reactiveSender)));
        assembly {
            mstore(add(patched, 36), paddedSender)
        }
        (success, ret) = recipient.call(patched);
    }
}

contract MockSystemContract is ISystemContract {
    struct StoredCallback {
        uint256 chainId;
        address recipient;
        uint64 gasLimit;
        bytes payload;
    }

    StoredCallback[] public queuedCallbacks;

    receive() external payable override {}

    function debt(address) external pure override returns (uint256) {
        return 0;
    }

    function subscribe(uint256, address, uint256, uint256, uint256, uint256) external override {}

    function unsubscribe(uint256, address, uint256, uint256, uint256, uint256) external override {}

    function requestCallback(CallbackVersion, bytes memory) external override {}

    function requestCallbackV_1_0(CallbackConfiguration_V_1_0 memory config_) external override {
        queuedCallbacks.push(
            StoredCallback({
                chainId: config_.chainId,
                recipient: config_.recipient,
                gasLimit: config_.gasLimit,
                payload: config_.payload
            })
        );
    }

    function callbacksCount() external view returns (uint256) {
        return queuedCallbacks.length;
    }

    function getCallback(uint256 idx) external view returns (StoredCallback memory) {
        return queuedCallbacks[idx];
    }

    function dispatchLog(address reactiveContract, IReactive.LogRecord calldata log_) external {
        IReactive(payable(reactiveContract)).react(log_);
    }
}

contract CappedRepayAdapter is ILendingAdapter {
    IERC20 public immutable token;
    uint256 public debt = 2_000e6;
    uint256 public constant CAP = 100e6;

    constructor(IERC20 token_) {
        token = token_;
    }

    function collateralAsset() external pure override returns (address) {
        return address(1);
    }

    function debtAsset() external view override returns (address) {
        return address(token);
    }

    function repayFor(address, uint256 repayAmount) external override returns (uint256 actualRepaid) {
        actualRepaid = repayAmount > CAP ? CAP : repayAmount;
        debt -= actualRepaid;
        token.transferFrom(msg.sender, address(this), actualRepaid);
    }

    function getPosition(address)
        external
        view
        override
        returns (uint256, uint256, uint256, uint256)
    {
        return (1e18, debt, 8_000, 10_720);
    }
}

contract IntegrationLoopTest is Test {
    address internal constant SYSTEM_ADDR = 0x8888888888888888888888888888888888888888;
    uint256 internal constant BASE_SEPOLIA_ID = 84532;

    address internal deployer = makeAddr("deployer");
    address internal treasury = makeAddr("treasury");
    address internal lp = makeAddr("lp");
    address internal user = makeAddr("user");

    MockERC20 internal weth;
    MockERC20 internal usdc;
    MockAggregatorV3 internal chainlink;
    MockCallbackProxy internal callbackProxy;
    MockSystemContract internal systemContract;

    PriceOracleAdapter internal oracle;
    YieldVault internal yieldVault;
    LendingMarket internal market;
    BufferVault internal bufferVault;
    BufferReactive internal reactive;

    function setUp() public {
        vm.warp(1_700_000_000);

        MockSystemContract impl = new MockSystemContract();
        vm.etch(SYSTEM_ADDR, address(impl).code);
        systemContract = MockSystemContract(payable(SYSTEM_ADDR));

        vm.startPrank(deployer);
        weth = new MockERC20("Wrapped Ether", "WETH", 18);
        usdc = new MockERC20("USD Coin", "USDC", 6);
        chainlink = new MockAggregatorV3(3000e8);
        callbackProxy = new MockCallbackProxy();

        reactive = new BufferReactive(deployer, BASE_SEPOLIA_ID, BASE_SEPOLIA_ID, 400_000);
        oracle = new PriceOracleAdapter(deployer, address(weth), address(chainlink), 3000e8, true);
        yieldVault = new YieldVault(IERC20(address(usdc)), deployer, treasury, 1000); // 10% yield spread
        market = new LendingMarket(deployer, address(weth), address(usdc), address(oracle));
        bufferVault = new BufferVault(
            ICallbackProxy(payable(address(callbackProxy))),
            address(reactive),
            deployer,
            address(market),
            address(yieldVault),
            treasury,
            80 // 0.8% rescue fee
        );

        market.setBufferVault(address(bufferVault));
        reactive.configureSubscriptions(address(oracle), address(bufferVault));
        vm.stopPrank();

        // Seed lending market liquidity.
        usdc.mint(lp, 100_000e6);
        vm.startPrank(lp);
        usdc.approve(address(market), type(uint256).max);
        market.fundLiquidity(100_000e6);
        vm.stopPrank();

        // Seed user with WETH collateral, USDC reserve, and ETH for gas credit.
        weth.mint(user, 2e18);
        usdc.mint(user, 2_000e6);
        vm.deal(user, 1 ether);
    }

    function test_FullReactiveRescueLoop_WithYieldAndFees() public {
        vm.startPrank(user);
        weth.approve(address(market), type(uint256).max);
        usdc.approve(address(bufferVault), type(uint256).max);

        // User supplies 1 WETH ($3,000) and borrows 2,000 USDC (HF = 1.20).
        market.depositCollateral(1e18);
        market.borrow(2_000e6);

        // User configures BufferVault with 1,000 USDC reserve, trigger 1.10, target 1.25, cooldown 30s.
        bufferVault.configureAndDeposit{ value: 0.01 ether }(1_000e6, 11_000, 12_500, 30, 0);
        vm.stopPrank();

        assertEq(callbackProxy.reserves(address(bufferVault)), 0.01 ether);

        // Donate 100 USDC yield into YieldVault (10% goes to treasury, 90 USDC raises user's reserve).
        usdc.mint(lp, 100e6);
        vm.startPrank(lp);
        usdc.approve(address(yieldVault), 100e6);
        yieldVault.donateYield(100e6);
        vm.stopPrank();

        assertEq(usdc.balanceOf(treasury), 10e6);
        assertApproxEqAbs(bufferVault.getUserReserveUsdc(user), 1_090e6, 2);

        // Mirror PositionConfigured into BufferReactive via System Contract.
        _syncPositionLogToReactive(1e18, 2_000e6, 8_000, 11_000, 12_500, 30, 1_090e6, true);
        assertEq(reactive.activeUsersCount(), 1);

        // Simulate 11% ETH price crash ($3,000 -> $2,670). HF drops to 1.068 <= 1.10.
        uint256 oldPrice = oracle.currentPrice();
        oracle.simulatePriceDrop(1100);
        uint256 newPrice = oracle.currentPrice();
        assertEq(newPrice, 2670e8);

        // Dispatch PriceUpdated log to BufferReactive.react().
        _dispatchPriceLogToReactive(oldPrice, newPrice, true);
        assertEq(systemContract.callbacksCount(), 1);

        MockSystemContract.StoredCallback memory cb = systemContract.getCallback(0);
        assertEq(cb.chainId, BASE_SEPOLIA_ID);
        assertEq(cb.recipient, address(bufferVault));

        // Callback Proxy executes executeRescue on Base Sepolia.
        (bool ok, ) = callbackProxy.deliver(address(reactive), cb.recipient, cb.payload);
        assertTrue(ok);

        (uint256 colAfter, uint256 debtAfter, , uint256 hfAfter) = market.getPosition(user);
        assertEq(colAfter, 1e18);
        assertLt(debtAfter, 2_000e6);
        assertGe(hfAfter, 12_490);
        assertEq(bufferVault.totalRescuesCount(), 1);
        assertGt(bufferVault.totalFeesEarnedUsdc(), 0);
        assertGt(usdc.balanceOf(treasury), 10e6);
    }

    function test_TimestampCooldownPreventsDuplicateRescueOnFastBlocks() public {
        vm.startPrank(user);
        weth.approve(address(market), type(uint256).max);
        usdc.approve(address(bufferVault), type(uint256).max);
        market.depositCollateral(1e18);
        market.borrow(2_000e6);
        bufferVault.configureAndDeposit{ value: 0.01 ether }(1_000e6, 11_000, 12_500, 30, 0);
        vm.stopPrank();

        _syncPositionLogToReactive(1e18, 2_000e6, 8_000, 11_000, 12_500, 30, 1_000e6, true);

        uint256 oldPrice = oracle.currentPrice();
        oracle.simulatePriceDrop(1100);
        _dispatchPriceLogToReactive(oldPrice, oracle.currentPrice(), true);
        assertEq(systemContract.callbacksCount(), 1);

        // Simulate 200ms / 1s fast block update within 30s cooldown: must NOT queue a second callback.
        vm.warp(block.timestamp + 1);
        oldPrice = oracle.currentPrice();
        oracle.simulatePriceDrop(500);
        _dispatchPriceLogToReactive(oldPrice, oracle.currentPrice(), true);
        assertEq(systemContract.callbacksCount(), 1);

        // After cooldown expires, another drop triggers a fresh rescue callback.
        vm.warp(block.timestamp + 31);
        oldPrice = oracle.currentPrice();
        oracle.simulatePriceDrop(500);
        _dispatchPriceLogToReactive(oldPrice, oracle.currentPrice(), true);
        assertEq(systemContract.callbacksCount(), 2);
    }

    function test_UnauthorizedCallbackReverts() public {
        vm.prank(user);
        vm.expectRevert(
            abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, user, address(callbackProxy))
        );
        bufferVault.executeRescue(address(reactive), user, 100e6, 2670e8);

        vm.prank(address(callbackProxy));
        vm.expectRevert(
            abi.encodeWithSelector(AbstractCallback.CallbackNotAuthorized.selector, user, address(reactive))
        );
        bufferVault.executeRescue(user, user, 100e6, 2670e8);
    }

    function test_WithdrawReserveAndSyncChainlinkPrice() public {
        vm.startPrank(user);
        usdc.approve(address(bufferVault), type(uint256).max);
        bufferVault.configureAndDeposit{ value: 0.005 ether }(500e6, 11_000, 12_500, 30, 0);
        bufferVault.withdrawReserve(200e6);
        vm.stopPrank();

        assertApproxEqAbs(bufferVault.getUserReserveUsdc(user), 300e6, 1);

        chainlink.setPrice(3250e8);
        uint256 synced = oracle.syncChainlinkPrice();
        assertEq(synced, 3250e8);
        assertFalse(oracle.stressMode());
    }

    function test_PartialReserveCapsRescueGracefully() public {
        vm.startPrank(user);
        weth.approve(address(market), type(uint256).max);
        usdc.approve(address(bufferVault), type(uint256).max);
        market.depositCollateral(1e18);
        market.borrow(2_000e6);
        // Reserve has only 100 USDC, smaller than full delta (~300+ USDC).
        bufferVault.configureAndDeposit{ value: 0.005 ether }(100e6, 11_000, 12_500, 30, 0);
        vm.stopPrank();

        _syncPositionLogToReactive(1e18, 2_000e6, 8_000, 11_000, 12_500, 30, 100e6, true);

        uint256 oldPrice = oracle.currentPrice();
        oracle.simulatePriceDrop(1100);
        _dispatchPriceLogToReactive(oldPrice, oracle.currentPrice(), true);

        MockSystemContract.StoredCallback memory cb = systemContract.getCallback(0);
        (bool ok, ) = callbackProxy.deliver(address(reactive), cb.recipient, cb.payload);
        assertTrue(ok);

        (, uint256 debtAfter, , ) = market.getPosition(user);
        // Reserve (~99.206 USDC repay + ~0.793 USDC fee) fully deployed without reverting.
        assertLt(debtAfter, 2_000e6);
        assertGt(debtAfter, 1_900e6);
        assertEq(bufferVault.getUserReserveUsdc(user), 0);
    }

    function test_LiquidationWorksOnlyWhenUnhealthy() public {
        vm.startPrank(user);
        weth.approve(address(market), type(uint256).max);
        market.depositCollateral(1e18);
        market.borrow(2_000e6);
        vm.stopPrank();

        // Healthy at $3,000 (HF = 1.20): liquidation must revert.
        usdc.mint(lp, 2_000e6);
        vm.startPrank(lp);
        usdc.approve(address(market), type(uint256).max);
        vm.expectRevert(LendingMarket.PositionHealthy.selector);
        market.liquidate(user);

        // Crash 20% via stress mode: liquidation MUST be blocked to stop simulated oracle theft.
        oracle.simulatePriceDrop(2000);
        vm.expectRevert(LendingMarket.LiquidationDisabledInStressMode.selector);
        market.liquidate(user);

        // Real Chainlink feed drop clears stressMode and enables legitimate liquidation.
        chainlink.setPrice(2400e8);
        oracle.syncChainlinkPrice();
        market.liquidate(user);
        vm.stopPrank();

        (uint256 colAfter, uint256 debtAfter, , ) = market.getPosition(user);
        assertEq(debtAfter, 0);
        assertLt(colAfter, 1e18);
    }

    function test_Security_GasCreditMinimumAndDepletion() public {
        address attacker = makeAddr("attacker");
        weth.mint(attacker, 1e18);
        usdc.mint(attacker, 600e6);
        vm.deal(attacker, 1 ether);

        vm.startPrank(attacker);
        weth.approve(address(market), type(uint256).max);
        usdc.approve(address(bufferVault), type(uint256).max);
        market.depositCollateral(1e18);
        market.borrow(1_500e6);

        // Below MIN_RESERVE_USDC (10 USDC) must revert.
        vm.expectRevert(BufferVault.ReserveBelowMinimum.selector);
        bufferVault.configureAndDeposit{ value: 0.001 ether }(5e6, 11_000, 12_500, 30, 0);

        // Below MIN_GAS_CREDIT_WEI (0.0005 ETH) must revert.
        vm.expectRevert(BufferVault.InsufficientGasCredit.selector);
        bufferVault.configureAndDeposit{ value: 0.0001 ether }(50e6, 11_000, 12_500, 30, 0);

        // Exactly minimum gas credit (0.0005 ETH) activates protection; one rescue (0.0003 debit) drops below floor and deactivates.
        bufferVault.configureAndDeposit{ value: 0.0005 ether }(500e6, 11_000, 12_500, 10, 0);
        vm.stopPrank();

        // Trigger rescue via Reactive flow for attacker.
        bytes memory data = abi.encode(1e18, 1_500e6, 8_000, 11_000, 12_500, 10, 500e6, true);
        systemContract.dispatchLog(
            address(reactive),
            IReactive.LogRecord({
                chainId: BASE_SEPOLIA_ID,
                contractAddress: address(bufferVault),
                topic0: reactive.POSITION_CONFIGURED_TOPIC0(),
                topic1: uint256(uint160(attacker)),
                topic2: 0,
                topic3: 0,
                data: data,
                blockNumber: block.number,
                opCode: 0,
                blockHash: 0,
                txHash: 0,
                logIndex: 0
            })
        );

        uint256 oldPrice = oracle.currentPrice();
        oracle.simulatePriceDrop(3300); // $3000 -> $2010 (HF = 1.072)
        bytes memory priceData = abi.encode(oldPrice, oracle.currentPrice(), block.timestamp, true);
        systemContract.dispatchLog(
            address(reactive),
            IReactive.LogRecord({
                chainId: BASE_SEPOLIA_ID,
                contractAddress: address(oracle),
                topic0: reactive.PRICE_UPDATED_TOPIC0(),
                topic1: uint256(uint160(address(weth))),
                topic2: 0,
                topic3: 0,
                data: priceData,
                blockNumber: block.number,
                opCode: 0,
                blockHash: 0,
                txHash: 0,
                logIndex: 0
            })
        );

        MockSystemContract.StoredCallback memory cb = systemContract.getCallback(0);
        (bool ok, ) = callbackProxy.deliver(address(reactive), cb.recipient, cb.payload);
        assertTrue(ok);

        (, , , uint256 gasLeft, , , , bool activeAfter) = bufferVault.buffers(attacker);
        assertEq(gasLeft, 0.0002 ether);
        assertFalse(activeAfter);
    }

    function test_Security_UnauthorizedSyncRevertsAndAutoSyncEmits() public {
        address randomUser = makeAddr("randomUser");
        vm.prank(randomUser);
        vm.expectRevert(BufferVault.UnauthorizedSync.selector);
        bufferVault.syncPosition(user);

        // Authorized direct borrow on LendingMarket auto-notifies BufferVault and emits PositionConfigured.
        vm.startPrank(user);
        weth.approve(address(market), type(uint256).max);
        market.depositCollateral(1e18);
        vm.expectEmit(true, false, false, false, address(bufferVault));
        emit BufferVault.PositionConfigured(user, 1e18, 1_000e6, 8_000, 0, 0, 0, 0, false);
        market.borrow(1_000e6);
        vm.stopPrank();
    }

    function test_Security_LpIsolationAndFullWithdrawZeroDust() public {
        address outsider = makeAddr("outsider");
        usdc.mint(outsider, 500e6);

        // Outsider cannot withdraw LP's liquidity.
        vm.prank(outsider);
        vm.expectRevert(LendingMarket.InsufficientLpBalance.selector);
        market.withdrawLiquidity(1e6);

        // LP can withdraw only their own deposited liquidity.
        vm.prank(lp);
        market.withdrawLiquidity(10_000e6);
        assertEq(market.lpDeposits(lp), 90_000e6);

        // Full reserve withdrawal via redeem leaves zero shares and zero dust.
        vm.startPrank(user);
        usdc.approve(address(bufferVault), type(uint256).max);
        bufferVault.configureAndDeposit{ value: 0.005 ether }(500e6, 11_000, 12_500, 30, 0);
        uint256 reserve = bufferVault.getUserReserveUsdc(user);
        bufferVault.withdrawReserve(reserve);
        vm.stopPrank();

        (uint256 sharesAfter, , , , , , , bool activeAfter) = bufferVault.buffers(user);
        assertEq(sharesAfter, 0);
        assertFalse(activeAfter);
    }

    function test_Security_RefundUnusedRepayToYield() public {
        vm.startPrank(user);
        weth.approve(address(market), type(uint256).max);
        usdc.approve(address(bufferVault), type(uint256).max);
        market.depositCollateral(1e18);
        market.borrow(2_000e6);
        bufferVault.configureAndDeposit{ value: 0.01 ether }(1_000e6, 11_000, 12_500, 30, 0);
        vm.stopPrank();

        // Simulate price drop so callback executes rescue, and check zero USDC remains stranded in BufferVault.
        oracle.simulatePriceDrop(1100);
        bytes memory payload = abi.encodeWithSignature(
            "executeRescue(address,address,uint256,uint256)",
            address(0),
            user,
            500e6,
            oracle.currentPrice()
        );
        (bool ok, ) = callbackProxy.deliver(address(reactive), address(bufferVault), payload);
        assertTrue(ok);
        assertEq(usdc.balanceOf(address(bufferVault)), 0);

        // Verify partial adapter repay (< requested) refunds unused USDC back into YieldVault.
        CappedRepayAdapter cappedAdapter = new CappedRepayAdapter(IERC20(address(usdc)));
        BufferVault cappedVault = new BufferVault(
            ICallbackProxy(payable(address(callbackProxy))),
            address(reactive),
            deployer,
            address(cappedAdapter),
            address(yieldVault),
            treasury,
            80
        );
        vm.startPrank(user);
        usdc.approve(address(cappedVault), type(uint256).max);
        cappedVault.configureAndDeposit{ value: 0.01 ether }(500e6, 11_000, 12_500, 30, 0);
        vm.stopPrank();

        bytes memory cappedPayload = abi.encodeWithSignature(
            "executeRescue(address,address,uint256,uint256)",
            address(0),
            user,
            250e6,
            2670e8
        );
        (bool okCapped, ) = callbackProxy.deliver(address(reactive), address(cappedVault), cappedPayload);
        assertTrue(okCapped);
        assertEq(usdc.balanceOf(address(cappedVault)), 0);
        assertEq(usdc.allowance(address(cappedVault), address(cappedAdapter)), 0);
        // 500 - 100 (capped repay) - 2.00 (0.8% fee on 250) = 398 USDC preserved in yield reserve.
        assertApproxEqAbs(cappedVault.getUserReserveUsdc(user), 398e6, 10);
    }

    function _syncPositionLogToReactive(
        uint256 collateralWeth,
        uint256 debtUsdc,
        uint256 liqThresholdBps,
        uint16 triggerHfBps,
        uint16 targetHfBps,
        uint32 cooldownSeconds,
        uint256 reserveUsdc,
        bool active
    ) internal {
        bytes memory data = abi.encode(
            collateralWeth,
            debtUsdc,
            liqThresholdBps,
            triggerHfBps,
            targetHfBps,
            cooldownSeconds,
            reserveUsdc,
            active
        );

        IReactive.LogRecord memory log_ = IReactive.LogRecord({
            chainId: BASE_SEPOLIA_ID,
            contractAddress: address(bufferVault),
            topic0: reactive.POSITION_CONFIGURED_TOPIC0(),
            topic1: uint256(uint160(user)),
            topic2: 0,
            topic3: 0,
            data: data,
            blockNumber: block.number,
            opCode: 0,
            blockHash: 0,
            txHash: 0,
            logIndex: 0
        });

        systemContract.dispatchLog(address(reactive), log_);
    }

    function _dispatchPriceLogToReactive(uint256 oldPrice, uint256 newPrice, bool isSimulated) internal {
        bytes memory data = abi.encode(oldPrice, newPrice, block.timestamp, isSimulated);

        IReactive.LogRecord memory log_ = IReactive.LogRecord({
            chainId: BASE_SEPOLIA_ID,
            contractAddress: address(oracle),
            topic0: reactive.PRICE_UPDATED_TOPIC0(),
            topic1: uint256(uint160(address(weth))),
            topic2: 0,
            topic3: 0,
            data: data,
            blockNumber: block.number,
            opCode: 0,
            blockHash: 0,
            txHash: 0,
            logIndex: 0
        });

        systemContract.dispatchLog(address(reactive), log_);
    }
}
