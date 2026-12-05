// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title IYieldStrategy
/// @notice Minimal ERC-4626 subset used by BufferVault to deploy idle USDC reserves into yield.
interface IYieldStrategy {
    function asset() external view returns (address);

    function deposit(uint256 assets, address receiver) external returns (uint256 shares);

    function withdraw(uint256 assets, address receiver, address owner) external returns (uint256 shares);

    function redeem(uint256 shares, address receiver, address owner) external returns (uint256 assets);

    function convertToAssets(uint256 shares) external view returns (uint256);

    function maxWithdraw(address owner) external view returns (uint256);
}
