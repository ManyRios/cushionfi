// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { ReentrancyGuard } from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import { Math } from "@openzeppelin/contracts/utils/math/Math.sol";
import { AbstractCallback } from "@reactive/base/AbstractCallback.sol";
import { ICallbackProxy } from "../interfaces/ICallbackProxy.sol";
import { ILendingAdapter } from "../interfaces/ILendingAdapter.sol";
import { IYieldStrategy } from "../interfaces/IYieldStrategy.sol";

/// @title BufferVault
/// @notice Holds productive USDC collateral cushions and executes Reactive Omni rescue callbacks.
contract BufferVault is AbstractCallback, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    error ZeroAddress();
    error InvalidThresholds();
    error CooldownTooShort();
    error InsufficientReserve();
    error ReserveBelowMinimum();
    error InsufficientGasCredit();
    error UnauthorizedSync();
    error FeeTooHigh();

    event PositionConfigured(
        address indexed user,
        uint256 collateralWeth,
        uint256 debtUsdc,
        uint256 liqThresholdBps,
        uint16 triggerHfBps,
        uint16 targetHfBps,
        uint32 cooldownSeconds,
        uint256 reserveUsdc,
        bool active
    );

    event RescueExecuted(
        address indexed user,
        uint256 repayAmount,
        uint256 feeCharged,
        uint256 newHealthFactorBps,
        uint256 observedPrice,
        uint256 timestamp
    );

    event RescueSkipped(address indexed user, string reason, uint256 liveHealthFactorBps);
    event GasToppedUp(address indexed user, uint256 amountWei);
    event ReserveWithdrawn(address indexed user, uint256 assetsWithdrawn);

    struct BufferConfig {
        uint256 yieldShares;
        uint256 maxRescueUsdc;
        uint256 lastRescueAt;
        uint256 gasCreditWei;
        uint16 triggerHfBps;
        uint16 targetHfBps;
        uint32 cooldownSeconds;
        bool active;
    }

    uint16 public constant MAX_RESCUE_FEE_BPS = 300;
    uint32 public constant MIN_COOLDOWN_SECONDS = 10;
    uint256 public constant MIN_RESERVE_USDC = 10e6;
    uint256 public constant MIN_GAS_CREDIT_WEI = 0.0005 ether;
    uint256 public constant RESCUE_GAS_DEBIT_WEI = 0.0003 ether;
    uint256 public constant BPS_DENOMINATOR = 10_000;

    ILendingAdapter public immutable lendingAdapter;
    IYieldStrategy public immutable yieldStrategy;
    IERC20 public immutable usdc;

    address public treasury;
    uint16 public rescueFeeBps;
    uint256 public totalRescuedUsdc;
    uint256 public totalFeesEarnedUsdc;
    uint256 public totalRescuesCount;

    mapping(address => BufferConfig) public buffers;

    constructor(
        ICallbackProxy callbackProxy_,
        address reactiveSender_,
        address initialOwner_,
        address lendingAdapter_,
        address yieldStrategy_,
        address treasury_,
        uint16 rescueFeeBps_
    ) payable AbstractCallback(callbackProxy_, reactiveSender_) Ownable(initialOwner_) {
        if (lendingAdapter_ == address(0) || yieldStrategy_ == address(0) || treasury_ == address(0)) {
            revert ZeroAddress();
        }
        if (rescueFeeBps_ > MAX_RESCUE_FEE_BPS) revert FeeTooHigh();

        lendingAdapter = ILendingAdapter(lendingAdapter_);
        yieldStrategy = IYieldStrategy(yieldStrategy_);
        usdc = IERC20(IYieldStrategy(yieldStrategy_).asset());
        treasury = treasury_;
        rescueFeeBps = rescueFeeBps_;

        if (msg.value > 0) {
            callbackProxy_.depositTo{ value: msg.value }(address(this));
        }
    }

    function setTreasury(address newTreasury) external onlyOwner {
        if (newTreasury == address(0)) revert ZeroAddress();
        treasury = newTreasury;
    }

    function setRescueFeeBps(uint16 newFeeBps) external onlyOwner {
        if (newFeeBps > MAX_RESCUE_FEE_BPS) revert FeeTooHigh();
        rescueFeeBps = newFeeBps;
    }

    /// @notice Configures user thresholds, deposits USDC reserve into yield, and pre-funds callback gas.
    function configureAndDeposit(
        uint256 usdcAmount,
        uint16 triggerHfBps,
        uint16 targetHfBps,
        uint32 cooldownSeconds,
        uint256 maxRescueUsdc
    ) external payable nonReentrant {
        if (triggerHfBps < 10_100 || targetHfBps <= triggerHfBps) revert InvalidThresholds();
        if (cooldownSeconds < MIN_COOLDOWN_SECONDS) revert CooldownTooShort();

        BufferConfig storage cfg = buffers[msg.sender];

        if (usdcAmount > 0) {
            usdc.safeTransferFrom(msg.sender, address(this), usdcAmount);
            usdc.forceApprove(address(yieldStrategy), usdcAmount);
            uint256 shares = yieldStrategy.deposit(usdcAmount, address(this));
            usdc.forceApprove(address(yieldStrategy), 0);
            cfg.yieldShares += shares;
        }

        if (msg.value > 0) {
            ICallbackProxy(payable(address(_SERVICE_PROVIDER))).depositTo{ value: msg.value }(address(this));
            cfg.gasCreditWei += msg.value;
            emit GasToppedUp(msg.sender, msg.value);
        }

        uint256 reserveAssets = yieldStrategy.convertToAssets(cfg.yieldShares);
        if (usdcAmount > 0 && reserveAssets < MIN_RESERVE_USDC) {
            revert ReserveBelowMinimum();
        }
        if (cfg.yieldShares > 0 && cfg.gasCreditWei < MIN_GAS_CREDIT_WEI) {
            revert InsufficientGasCredit();
        }

        cfg.triggerHfBps = triggerHfBps;
        cfg.targetHfBps = targetHfBps;
        cfg.cooldownSeconds = cooldownSeconds;
        cfg.maxRescueUsdc = maxRescueUsdc;
        cfg.active = cfg.yieldShares > 0 && cfg.gasCreditWei >= MIN_GAS_CREDIT_WEI;

        _emitPositionConfigured(msg.sender);
    }

    /// @notice Emits latest lending and reserve metrics from authorized callers only to prevent Reactive gas spam.
    function syncPosition(address user) external {
        if (
            msg.sender != user &&
            msg.sender != address(lendingAdapter) &&
            msg.sender != owner()
        ) {
            revert UnauthorizedSync();
        }
        _emitPositionConfigured(user);
    }

    /// @notice Withdraws idle USDC reserve plus accrued yield back to the user.
    function withdrawReserve(uint256 usdcAmount) external nonReentrant {
        BufferConfig storage cfg = buffers[msg.sender];
        uint256 availableAssets = yieldStrategy.convertToAssets(cfg.yieldShares);
        if (usdcAmount == 0 || usdcAmount > availableAssets) revert InsufficientReserve();

        uint256 assetsOut;
        if (usdcAmount == availableAssets) {
            assetsOut = yieldStrategy.redeem(cfg.yieldShares, msg.sender, address(this));
            cfg.yieldShares = 0;
        } else {
            uint256 sharesBurned = yieldStrategy.withdraw(usdcAmount, msg.sender, address(this));
            cfg.yieldShares = sharesBurned >= cfg.yieldShares ? 0 : cfg.yieldShares - sharesBurned;
            assetsOut = usdcAmount;
        }

        if (cfg.yieldShares == 0) {
            cfg.active = false;
        }

        emit ReserveWithdrawn(msg.sender, assetsOut);
        _emitPositionConfigured(msg.sender);
    }

    /// @notice Funds callback proxy gas reserve on behalf of a user.
    function topUpGas(address user) external payable nonReentrant {
        if (msg.value == 0) return;
        ICallbackProxy(payable(address(_SERVICE_PROVIDER))).depositTo{ value: msg.value }(address(this));
        BufferConfig storage cfg = buffers[user];
        cfg.gasCreditWei += msg.value;
        if (cfg.yieldShares > 0 && cfg.gasCreditWei >= MIN_GAS_CREDIT_WEI && cfg.triggerHfBps >= 10_100) {
            cfg.active = true;
            _emitPositionConfigured(user);
        }
        emit GasToppedUp(user, msg.value);
    }

    /// @notice Callback entrypoint invoked by Base Sepolia Callback Proxy when Reactive Omni detects danger.
    function executeRescue(
        address reactiveSender,
        address user,
        uint256 requestedRepayUsdc,
        uint256 observedPrice
    ) external onlyServiceProvider onlyCallbackSender(reactiveSender) nonReentrant {
        BufferConfig storage cfg = buffers[user];
        if (!cfg.active || cfg.yieldShares == 0) {
            emit RescueSkipped(user, "inactive_or_empty", 0);
            return;
        }

        if (cfg.gasCreditWei < MIN_GAS_CREDIT_WEI) {
            cfg.active = false;
            emit RescueSkipped(user, "insufficient_gas_credit", 0);
            _emitPositionConfigured(user);
            return;
        }

        if (cfg.lastRescueAt != 0 && block.timestamp < cfg.lastRescueAt + cfg.cooldownSeconds) {
            emit RescueSkipped(user, "cooldown_active", 0);
            return;
        }

        (, uint256 debtUsdc, , uint256 liveHfBps) = lendingAdapter.getPosition(user);
        if (debtUsdc == 0 || liveHfBps > cfg.triggerHfBps) {
            emit RescueSkipped(user, "position_already_safe", liveHfBps);
            _emitPositionConfigured(user);
            return;
        }

        (uint256 repayAmount, uint256 fee) = _calculateRescueAmounts(
            cfg,
            debtUsdc,
            liveHfBps,
            requestedRepayUsdc
        );
        if (repayAmount == 0) {
            emit RescueSkipped(user, "zero_or_insufficient_reserve", liveHfBps);
            _emitPositionConfigured(user);
            return;
        }

        uint256 actualRepaid = _pullAndRepay(cfg, user, repayAmount, fee);
        (, , , uint256 newHfBps) = lendingAdapter.getPosition(user);

        emit RescueExecuted(user, actualRepaid, fee, newHfBps, observedPrice, block.timestamp);
        _emitPositionConfigured(user);
    }

    function _calculateRescueAmounts(
        BufferConfig storage cfg,
        uint256 debtUsdc,
        uint256 liveHfBps,
        uint256 requestedRepayUsdc
    ) internal view returns (uint256 repayAmount, uint256 fee) {
        // Compute exact repay needed on live destination state to bring HF to targetHfBps.
        uint256 targetDebtUsdc = Math.mulDiv(debtUsdc, liveHfBps, cfg.targetHfBps);
        uint256 repayNeeded = debtUsdc > targetDebtUsdc ? debtUsdc - targetDebtUsdc : 0;
        if (repayNeeded == 0) return (0, 0);

        repayAmount = requestedRepayUsdc > 0
            ? Math.min(requestedRepayUsdc, repayNeeded)
            : repayNeeded;

        if (cfg.maxRescueUsdc > 0 && repayAmount > cfg.maxRescueUsdc) {
            repayAmount = cfg.maxRescueUsdc;
        }

        uint256 availableAssets = yieldStrategy.convertToAssets(cfg.yieldShares);
        if (availableAssets == 0) return (0, 0);

        fee = Math.mulDiv(repayAmount, rescueFeeBps, BPS_DENOMINATOR);
        if (repayAmount + fee > availableAssets) {
            repayAmount = Math.mulDiv(availableAssets, BPS_DENOMINATOR, BPS_DENOMINATOR + rescueFeeBps);
            fee = availableAssets - repayAmount;
        }
    }

    function _pullAndRepay(
        BufferConfig storage cfg,
        address user,
        uint256 repayAmount,
        uint256 fee
    ) internal returns (uint256 actualRepaid) {
        uint256 sharesBurned = yieldStrategy.withdraw(repayAmount + fee, address(this), address(this));
        cfg.yieldShares = sharesBurned >= cfg.yieldShares ? 0 : cfg.yieldShares - sharesBurned;
        cfg.lastRescueAt = block.timestamp;
        cfg.gasCreditWei = cfg.gasCreditWei > RESCUE_GAS_DEBIT_WEI
            ? cfg.gasCreditWei - RESCUE_GAS_DEBIT_WEI
            : 0;

        if (fee > 0) {
            usdc.safeTransfer(treasury, fee);
        }

        usdc.forceApprove(address(lendingAdapter), repayAmount);
        actualRepaid = lendingAdapter.repayFor(user, repayAmount);
        usdc.forceApprove(address(lendingAdapter), 0);

        // Refund any unused repayment back into yield if the adapter repaid less than requested.
        if (actualRepaid < repayAmount) {
            uint256 unused = repayAmount - actualRepaid;
            usdc.forceApprove(address(yieldStrategy), unused);
            cfg.yieldShares += yieldStrategy.deposit(unused, address(this));
            usdc.forceApprove(address(yieldStrategy), 0);
        }

        if (cfg.yieldShares == 0 || cfg.gasCreditWei < MIN_GAS_CREDIT_WEI) {
            cfg.active = false;
        }

        totalRescuedUsdc += actualRepaid;
        totalFeesEarnedUsdc += fee;
        totalRescuesCount += 1;
    }

    function getUserReserveUsdc(address user) external view returns (uint256) {
        return yieldStrategy.convertToAssets(buffers[user].yieldShares);
    }

    function getProxyDebt() external view returns (uint256) {
        return _SERVICE_PROVIDER.debt(address(this));
    }

    function _emitPositionConfigured(address user) internal {
        BufferConfig memory cfg = buffers[user];
        (uint256 collateralWeth, uint256 debtUsdc, uint256 liqThresholdBps, ) = lendingAdapter.getPosition(user);
        uint256 reserveUsdc = yieldStrategy.convertToAssets(cfg.yieldShares);

        emit PositionConfigured(
            user,
            collateralWeth,
            debtUsdc,
            liqThresholdBps,
            cfg.triggerHfBps,
            cfg.targetHfBps,
            cfg.cooldownSeconds,
            reserveUsdc,
            cfg.active
        );
    }
}
