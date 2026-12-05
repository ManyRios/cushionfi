// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title ILendingAdapter
/// @notice Unified lending interface decoupling BufferVault from specific lending protocols.
interface ILendingAdapter {
    function collateralAsset() external view returns (address);

    function debtAsset() external view returns (address);

    function repayFor(address user, uint256 repayAmount) external returns (uint256 actualRepaid);

    function getPosition(address user)
        external
        view
        returns (
            uint256 collateralAmount,
            uint256 debtAmount,
            uint256 liqThresholdBps,
            uint256 healthFactorBps
        );
}
