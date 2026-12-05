// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { Math } from "@openzeppelin/contracts/utils/math/Math.sol";
import { AbstractReactive } from "@reactive/base/AbstractReactive.sol";
import { IReactive } from "@reactive/interfaces/IReactive.sol";
import { ISystemContract } from "@reactive/interfaces/ISystemContract.sol";

/// @title BufferReactive
/// @notice Reactive Omni contract monitoring price and position events to dispatch ~1s rescue callbacks.
contract BufferReactive is AbstractReactive, Ownable {
    error InvalidChainId();
    error InvalidGasLimit();
    error ZeroAddress();

    event SubscriptionsConfigured(address indexed oracle, address indexed vault);
    event PositionMirrored(address indexed user, uint256 debtUsdc, uint256 reserveUsdc, bool active);
    event RescueTriggered(
        address indexed user,
        uint256 computedHfBps,
        uint256 repayUsdc,
        uint256 observedPrice,
        uint256 timestamp
    );

    struct PositionState {
        address vault;
        uint256 collateralWeth;
        uint256 debtUsdc;
        uint256 liqThresholdBps;
        uint256 reserveUsdc;
        uint256 lastRescueAt;
        uint16 triggerHfBps;
        uint16 targetHfBps;
        uint32 cooldownSeconds;
        bool active;
    }

    uint256 public constant PRICE_UPDATED_TOPIC0 =
        uint256(keccak256("PriceUpdated(address,uint256,uint256,uint256,bool)"));

    uint256 public constant POSITION_CONFIGURED_TOPIC0 =
        uint256(keccak256("PositionConfigured(address,uint256,uint256,uint256,uint16,uint16,uint32,uint256,bool)"));

    uint256 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant MAX_BATCH_SIZE = 25;

    uint256 public immutable originChainId;
    uint256 public immutable destinationChainId;
    uint64 public callbackGasLimit;

    address public monitoredOracle;
    address public monitoredVault;
    uint256 public batchCursor;

    mapping(address => PositionState) public positions;
    address[] private _activeUsers;
    mapping(address => uint256) private _activeUserIndexPlusOne;

    constructor(
        address initialOwner_,
        uint256 originChainId_,
        uint256 destinationChainId_,
        uint64 callbackGasLimit_
    ) payable Ownable(initialOwner_) {
        if (originChainId_ == 0 || destinationChainId_ == 0) revert InvalidChainId();
        if (callbackGasLimit_ < 100_000) revert InvalidGasLimit();

        originChainId = originChainId_;
        destinationChainId = destinationChainId_;
        callbackGasLimit = callbackGasLimit_;
    }

    /// @notice Subscribes to origin oracle price updates and destination vault position sync events.
    function configureSubscriptions(address oracle_, address vault_) external onlyOwner {
        if (oracle_ == address(0) || vault_ == address(0)) revert ZeroAddress();

        monitoredOracle = oracle_;
        monitoredVault = vault_;

        SYSTEM.subscribe(
            originChainId,
            oracle_,
            PRICE_UPDATED_TOPIC0,
            REACTIVE_IGNORE,
            REACTIVE_IGNORE,
            REACTIVE_IGNORE
        );

        SYSTEM.subscribe(
            destinationChainId,
            vault_,
            POSITION_CONFIGURED_TOPIC0,
            REACTIVE_IGNORE,
            REACTIVE_IGNORE,
            REACTIVE_IGNORE
        );

        emit SubscriptionsConfigured(oracle_, vault_);
    }

    function setCallbackGasLimit(uint64 newGasLimit) external onlyOwner {
        if (newGasLimit < 100_000) revert InvalidGasLimit();
        callbackGasLimit = newGasLimit;
    }

    function coverDebt() external onlyOwner {
        _coverDebt();
    }

    function activeUsersCount() external view returns (uint256) {
        return _activeUsers.length;
    }

    /// @inheritdoc IReactive
    function react(LogRecord calldata log) external override onlySystem {
        if (log.topic0 == POSITION_CONFIGURED_TOPIC0 && log.contractAddress == monitoredVault) {
            _handlePositionConfigured(log);
            return;
        }

        if (log.topic0 == PRICE_UPDATED_TOPIC0 && log.contractAddress == monitoredOracle) {
            _handlePriceUpdated(log);
        }
    }

    function _handlePositionConfigured(LogRecord calldata log) internal {
        address user = address(uint160(log.topic1));
        (
            uint256 collateralWeth,
            uint256 debtUsdc,
            uint256 liqThresholdBps,
            uint16 triggerHfBps,
            uint16 targetHfBps,
            uint32 cooldownSeconds,
            uint256 reserveUsdc,
            bool active
        ) = abi.decode(log.data, (uint256, uint256, uint256, uint16, uint16, uint32, uint256, bool));

        PositionState storage pos = positions[user];
        pos.vault = log.contractAddress;
        pos.collateralWeth = collateralWeth;
        pos.debtUsdc = debtUsdc;
        pos.liqThresholdBps = liqThresholdBps;
        pos.triggerHfBps = triggerHfBps;
        pos.targetHfBps = targetHfBps;
        pos.cooldownSeconds = cooldownSeconds;
        pos.reserveUsdc = reserveUsdc;
        pos.active = active;

        if (active && debtUsdc > 0 && reserveUsdc > 0) {
            _addActiveUser(user);
        } else {
            _removeActiveUser(user);
        }

        emit PositionMirrored(user, debtUsdc, reserveUsdc, active);
    }

    function _handlePriceUpdated(LogRecord calldata log) internal {
        uint256 len = _activeUsers.length;
        if (len == 0) return;

        (, uint256 newPrice8, , ) = abi.decode(log.data, (uint256, uint256, uint256, bool));
        if (newPrice8 == 0) return;

        uint256 iterations = len < MAX_BATCH_SIZE ? len : MAX_BATCH_SIZE;
        uint256 cursor = batchCursor >= len ? 0 : batchCursor;

        for (uint256 i = 0; i < iterations; i++) {
            address user = _activeUsers[cursor];
            _evaluateAndTrigger(user, newPrice8);
            cursor = (cursor + 1) % len;
        }

        batchCursor = cursor;
    }

    function _evaluateAndTrigger(address user, uint256 price8) internal {
        PositionState storage pos = positions[user];
        if (!pos.active || pos.debtUsdc == 0 || pos.reserveUsdc == 0) return;

        // Enforce timestamp-based cooldown to prevent duplicate triggers on fast 200ms L2 blocks.
        if (pos.lastRescueAt != 0 && block.timestamp < pos.lastRescueAt + pos.cooldownSeconds) {
            return;
        }

        uint256 collateralUsdc = Math.mulDiv(pos.collateralWeth, price8, 1e20);
        uint256 hfBps = Math.mulDiv(collateralUsdc, pos.liqThresholdBps, pos.debtUsdc);

        if (hfBps > pos.triggerHfBps) {
            return;
        }

        uint256 targetDebtUsdc = Math.mulDiv(collateralUsdc, pos.liqThresholdBps, pos.targetHfBps);
        if (pos.debtUsdc <= targetDebtUsdc) {
            return;
        }

        uint256 repayUsdc = pos.debtUsdc - targetDebtUsdc;
        pos.lastRescueAt = block.timestamp;

        bytes memory payload = abi.encodeWithSignature(
            "executeRescue(address,address,uint256,uint256)",
            address(0),
            user,
            repayUsdc,
            price8
        );

        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: destinationChainId,
                recipient: pos.vault,
                gasLimit: callbackGasLimit,
                payload: payload
            })
        );

        emit RescueTriggered(user, hfBps, repayUsdc, price8, block.timestamp);
    }

    function _addActiveUser(address user) internal {
        if (_activeUserIndexPlusOne[user] != 0) return;
        _activeUsers.push(user);
        _activeUserIndexPlusOne[user] = _activeUsers.length;
    }

    function _removeActiveUser(address user) internal {
        uint256 indexPlusOne = _activeUserIndexPlusOne[user];
        if (indexPlusOne == 0) return;

        uint256 idx = indexPlusOne - 1;
        uint256 lastIdx = _activeUsers.length - 1;

        if (idx != lastIdx) {
            address lastUser = _activeUsers[lastIdx];
            _activeUsers[idx] = lastUser;
            _activeUserIndexPlusOne[lastUser] = indexPlusOne;
        }

        _activeUsers.pop();
        delete _activeUserIndexPlusOne[user];
    }
}
