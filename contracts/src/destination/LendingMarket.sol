// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { ReentrancyGuard } from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import { Math } from "@openzeppelin/contracts/utils/math/Math.sol";
import { ILendingAdapter } from "../interfaces/ILendingAdapter.sol";
import { PriceOracleAdapter } from "./PriceOracleAdapter.sol";

interface IBufferSyncTarget {
    function syncPosition(address user) external;
}

/// @title LendingMarket
/// @notice WETH-collateralized USDC lending market on Base Sepolia implementing ILendingAdapter.
contract LendingMarket is ILendingAdapter, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    error ZeroAmount();
    error InsufficientCollateral();
    error InsufficientLiquidity();
    error InsufficientLpBalance();
    error HealthFactorTooLow();
    error PositionHealthy();
    error LiquidationDisabledInStressMode();
    error NoDebt();

    event CollateralDeposited(address indexed user, uint256 amount);
    event CollateralWithdrawn(address indexed user, uint256 amount);
    event Borrowed(address indexed user, uint256 amount, uint256 totalDebt);
    event Repaid(address indexed payer, address indexed user, uint256 amount, uint256 remainingDebt);
    event Liquidated(
        address indexed liquidator,
        address indexed user,
        uint256 debtCovered,
        uint256 collateralSeized
    );
    event LiquidityFunded(address indexed provider, uint256 amount);
    event LiquidityWithdrawn(address indexed provider, uint256 amount);
    event BufferVaultUpdated(address indexed newBufferVault);

    struct Account {
        uint256 collateralWeth;
        uint256 debtUsdc;
        uint256 lastAccrualAt;
    }

    uint256 public constant LIQUIDATION_THRESHOLD_BPS = 8000;
    uint256 public constant BORROW_LTV_BPS = 7500;
    uint256 public constant LIQUIDATION_PENALTY_BPS = 800;
    uint256 public constant ANNUAL_INTEREST_BPS = 500;
    uint256 public constant SECONDS_PER_YEAR = 365 days;
    uint256 public constant BPS_DENOMINATOR = 10_000;

    IERC20 public immutable weth;
    IERC20 public immutable usdc;
    PriceOracleAdapter public immutable oracle;

    address public bufferVault;
    uint256 public totalLiquidityPool;
    uint256 public totalDebtOutstanding;

    mapping(address => uint256) public lpDeposits;
    mapping(address => Account) private _accounts;

    constructor(
        address initialOwner_,
        address weth_,
        address usdc_,
        address oracle_
    ) Ownable(initialOwner_) {
        weth = IERC20(weth_);
        usdc = IERC20(usdc_);
        oracle = PriceOracleAdapter(oracle_);
    }

    function setBufferVault(address newBufferVault) external onlyOwner {
        bufferVault = newBufferVault;
        emit BufferVaultUpdated(newBufferVault);
    }

    function collateralAsset() external view override returns (address) {
        return address(weth);
    }

    function debtAsset() external view override returns (address) {
        return address(usdc);
    }

    function fundLiquidity(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        lpDeposits[msg.sender] += amount;
        totalLiquidityPool += amount;
        emit LiquidityFunded(msg.sender, amount);
    }

    function withdrawLiquidity(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (amount > lpDeposits[msg.sender]) revert InsufficientLpBalance();
        if (amount > totalLiquidityPool) revert InsufficientLiquidity();

        lpDeposits[msg.sender] -= amount;
        totalLiquidityPool -= amount;
        usdc.safeTransfer(msg.sender, amount);
        emit LiquidityWithdrawn(msg.sender, amount);
    }

    function depositCollateral(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        _accrueInterest(msg.sender);
        weth.safeTransferFrom(msg.sender, address(this), amount);
        _accounts[msg.sender].collateralWeth += amount;
        emit CollateralDeposited(msg.sender, amount);
        _notifyBufferVault(msg.sender);
    }

    function withdrawCollateral(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        _accrueInterest(msg.sender);

        Account storage acc = _accounts[msg.sender];
        if (amount > acc.collateralWeth) revert InsufficientCollateral();
        acc.collateralWeth -= amount;

        if (acc.debtUsdc > 0 && _computeHfBps(acc.collateralWeth, acc.debtUsdc) < BPS_DENOMINATOR) {
            revert HealthFactorTooLow();
        }

        weth.safeTransfer(msg.sender, amount);
        emit CollateralWithdrawn(msg.sender, amount);
        _notifyBufferVault(msg.sender);
    }

    function borrow(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (amount > totalLiquidityPool) revert InsufficientLiquidity();

        _accrueInterest(msg.sender);

        Account storage acc = _accounts[msg.sender];
        uint256 newDebt = acc.debtUsdc + amount;
        uint256 collateralUsdc = _collateralValueUsdc(acc.collateralWeth);
        uint256 maxBorrowUsdc = Math.mulDiv(collateralUsdc, BORROW_LTV_BPS, BPS_DENOMINATOR);

        if (newDebt > maxBorrowUsdc) revert HealthFactorTooLow();

        acc.debtUsdc = newDebt;
        totalDebtOutstanding += amount;
        totalLiquidityPool -= amount;

        usdc.safeTransfer(msg.sender, amount);
        emit Borrowed(msg.sender, amount, newDebt);
        _notifyBufferVault(msg.sender);
    }

    function repay(uint256 amount) external nonReentrant returns (uint256 actualRepaid) {
        return _repayFor(msg.sender, msg.sender, amount);
    }

    function repayFor(address user, uint256 repayAmount) external override nonReentrant returns (uint256 actualRepaid) {
        return _repayFor(msg.sender, user, repayAmount);
    }

    /// @notice Liquidates an unhealthy account below HF 1.00 with an 8% collateral penalty.
    function liquidate(address user) external nonReentrant {
        // Prevent attackers from seizing real collateral using simulated testnet price drops.
        if (oracle.stressMode()) revert LiquidationDisabledInStressMode();

        _accrueInterest(user);
        Account storage acc = _accounts[user];
        if (acc.debtUsdc == 0) revert NoDebt();

        uint256 hfBps = _computeHfBps(acc.collateralWeth, acc.debtUsdc);
        if (hfBps >= BPS_DENOMINATOR) revert PositionHealthy();

        uint256 debtToCover = acc.debtUsdc;
        uint256 price8 = oracle.currentPrice();

        // Convert USDC debt + 8% penalty back into 18-decimal WETH.
        uint256 usdWithPenalty6 = Math.mulDiv(
            debtToCover,
            BPS_DENOMINATOR + LIQUIDATION_PENALTY_BPS,
            BPS_DENOMINATOR
        );
        uint256 collateralToSeize = Math.mulDiv(usdWithPenalty6, 1e20, price8);
        if (collateralToSeize > acc.collateralWeth) {
            collateralToSeize = acc.collateralWeth;
        }

        acc.debtUsdc = 0;
        acc.collateralWeth -= collateralToSeize;
        totalDebtOutstanding = totalDebtOutstanding >= debtToCover ? totalDebtOutstanding - debtToCover : 0;
        totalLiquidityPool += debtToCover;

        usdc.safeTransferFrom(msg.sender, address(this), debtToCover);
        weth.safeTransfer(msg.sender, collateralToSeize);

        emit Liquidated(msg.sender, user, debtToCover, collateralToSeize);
        _notifyBufferVault(user);
    }

    function getPosition(address user)
        external
        view
        override
        returns (
            uint256 collateralAmount,
            uint256 debtAmount,
            uint256 liqThresholdBps,
            uint256 healthFactorBps
        )
    {
        Account memory acc = _accounts[user];
        uint256 currentDebt = _previewAccruedDebt(acc);
        collateralAmount = acc.collateralWeth;
        debtAmount = currentDebt;
        liqThresholdBps = LIQUIDATION_THRESHOLD_BPS;
        healthFactorBps = _computeHfBps(collateralAmount, currentDebt);
    }

    function _repayFor(address payer, address user, uint256 repayAmount) internal returns (uint256 actualRepaid) {
        if (repayAmount == 0) revert ZeroAmount();
        _accrueInterest(user);

        Account storage acc = _accounts[user];
        if (acc.debtUsdc == 0) revert NoDebt();

        actualRepaid = repayAmount > acc.debtUsdc ? acc.debtUsdc : repayAmount;
        acc.debtUsdc -= actualRepaid;
        totalDebtOutstanding = totalDebtOutstanding >= actualRepaid ? totalDebtOutstanding - actualRepaid : 0;
        totalLiquidityPool += actualRepaid;

        usdc.safeTransferFrom(payer, address(this), actualRepaid);
        emit Repaid(payer, user, actualRepaid, acc.debtUsdc);

        if (payer != bufferVault) {
            _notifyBufferVault(user);
        }
    }

    function _notifyBufferVault(address user) internal {
        if (bufferVault == address(0)) return;
        try IBufferSyncTarget(bufferVault).syncPosition(user) {} catch {}
    }

    function _accrueInterest(address user) internal {
        Account storage acc = _accounts[user];
        if (acc.lastAccrualAt == 0) {
            acc.lastAccrualAt = block.timestamp;
            return;
        }
        if (acc.debtUsdc == 0 || block.timestamp <= acc.lastAccrualAt) {
            acc.lastAccrualAt = block.timestamp;
            return;
        }

        uint256 elapsed = block.timestamp - acc.lastAccrualAt;
        uint256 interest = Math.mulDiv(
            acc.debtUsdc,
            ANNUAL_INTEREST_BPS * elapsed,
            BPS_DENOMINATOR * SECONDS_PER_YEAR
        );

        acc.debtUsdc += interest;
        totalDebtOutstanding += interest;
        acc.lastAccrualAt = block.timestamp;
    }

    function _previewAccruedDebt(Account memory acc) internal view returns (uint256) {
        if (acc.debtUsdc == 0 || acc.lastAccrualAt == 0 || block.timestamp <= acc.lastAccrualAt) {
            return acc.debtUsdc;
        }
        uint256 elapsed = block.timestamp - acc.lastAccrualAt;
        uint256 interest = Math.mulDiv(
            acc.debtUsdc,
            ANNUAL_INTEREST_BPS * elapsed,
            BPS_DENOMINATOR * SECONDS_PER_YEAR
        );
        return acc.debtUsdc + interest;
    }

    function _collateralValueUsdc(uint256 collateralWeth) internal view returns (uint256) {
        if (collateralWeth == 0) return 0;
        uint256 price8 = oracle.currentPrice();
        // 1e18 (WETH) * 1e8 (USD price) / 1e20 = 1e6 (USDC).
        return Math.mulDiv(collateralWeth, price8, 1e20);
    }

    function _computeHfBps(uint256 collateralWeth, uint256 debtUsdc) internal view returns (uint256) {
        if (debtUsdc == 0) return type(uint256).max;
        uint256 collateralUsdc = _collateralValueUsdc(collateralWeth);
        return Math.mulDiv(collateralUsdc, LIQUIDATION_THRESHOLD_BPS, debtUsdc);
    }
}
