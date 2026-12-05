// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title IAggregatorV3
/// @notice Minimal Chainlink price feed interface for reading ETH/USD prices.
interface IAggregatorV3 {
    function decimals() external view returns (uint8);

    function latestRoundData()
        external
        view
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        );
}
