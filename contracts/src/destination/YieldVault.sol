// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import { ERC4626 } from "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { Math } from "@openzeppelin/contracts/utils/math/Math.sol";

/// @title YieldVault
/// @notice ERC-4626 USDC reserve vault that accrues yield for idle liquidation buffers and retains a protocol spread.
contract YieldVault is ERC4626, Ownable {
    using SafeERC20 for IERC20;

    error ZeroAddress();
    error SpreadTooHigh();
    error ZeroAmount();

    event YieldDistributed(uint256 grossAmount, uint256 netToVault, uint256 protocolSpread);
    event TreasuryUpdated(address indexed newTreasury);
    event YieldSpreadUpdated(uint16 newSpreadBps);

    uint16 public constant MAX_SPREAD_BPS = 3000;

    address public treasury;
    uint16 public yieldSpreadBps;
    uint256 public totalGrossYieldDistributed;
    uint256 public totalSpreadEarned;

    constructor(
        IERC20 asset_,
        address initialOwner_,
        address treasury_,
        uint16 yieldSpreadBps_
    ) ERC20("CushionFi Yield USDC", "cfyUSDC") ERC4626(asset_) Ownable(initialOwner_) {
        if (treasury_ == address(0)) revert ZeroAddress();
        if (yieldSpreadBps_ > MAX_SPREAD_BPS) revert SpreadTooHigh();
        treasury = treasury_;
        yieldSpreadBps = yieldSpreadBps_;
    }

    function setTreasury(address newTreasury) external onlyOwner {
        if (newTreasury == address(0)) revert ZeroAddress();
        treasury = newTreasury;
        emit TreasuryUpdated(newTreasury);
    }

    function setYieldSpreadBps(uint16 newSpreadBps) external onlyOwner {
        if (newSpreadBps > MAX_SPREAD_BPS) revert SpreadTooHigh();
        yieldSpreadBps = newSpreadBps;
        emit YieldSpreadUpdated(newSpreadBps);
    }

    /// @notice Streams yield into the vault without minting shares, raising share value for depositors.
    function donateYield(uint256 amount) external {
        if (amount == 0) revert ZeroAmount();

        IERC20 underlying = IERC20(asset());
        underlying.safeTransferFrom(msg.sender, address(this), amount);

        uint256 spread = Math.mulDiv(amount, yieldSpreadBps, 10_000);
        uint256 netToVault = amount - spread;

        if (spread > 0) {
            underlying.safeTransfer(treasury, spread);
        }

        totalGrossYieldDistributed += amount;
        totalSpreadEarned += spread;

        emit YieldDistributed(amount, netToVault, spread);
    }
}
