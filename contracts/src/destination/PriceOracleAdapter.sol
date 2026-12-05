// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { IAggregatorV3 } from "../interfaces/IAggregatorV3.sol";

/// @title PriceOracleAdapter
/// @notice Reads Chainlink ETH/USD prices and supports controlled stress simulations for testnet demos.
contract PriceOracleAdapter is Ownable {
    error InvalidPrice();
    error StalePrice();
    error ChainlinkNotConfigured();
    error SimulationDisabled();
    error InvalidDropBps();

    event PriceUpdated(
        address indexed asset,
        uint256 oldPrice,
        uint256 newPrice,
        uint256 timestamp,
        bool isSimulated
    );

    event PublicSimulationToggled(bool enabled);

    address public immutable baseAsset;
    IAggregatorV3 public immutable chainlinkFeed;

    uint256 public currentPrice;
    uint256 public lastUpdatedAt;
    bool public stressMode;
    bool public allowPublicSimulation;

    uint256 public constant MAX_STALE_SECONDS = 24 hours;

    constructor(
        address initialOwner,
        address baseAsset_,
        address chainlinkFeed_,
        uint256 initialPrice_,
        bool allowPublicSimulation_
    ) Ownable(initialOwner) {
        if (initialPrice_ == 0) revert InvalidPrice();
        baseAsset = baseAsset_;
        chainlinkFeed = IAggregatorV3(chainlinkFeed_);
        currentPrice = initialPrice_;
        lastUpdatedAt = block.timestamp;
        allowPublicSimulation = allowPublicSimulation_;
    }

    function setAllowPublicSimulation(bool enabled) external onlyOwner {
        allowPublicSimulation = enabled;
        emit PublicSimulationToggled(enabled);
    }

    /// @notice Syncs the live Chainlink ETH/USD price and clears stress mode.
    function syncChainlinkPrice() external returns (uint256 newPrice) {
        if (address(chainlinkFeed) == address(0)) revert ChainlinkNotConfigured();

        (, int256 answer, , uint256 updatedAt, ) = chainlinkFeed.latestRoundData();
        if (answer <= 0) revert InvalidPrice();
        if (updatedAt == 0 || block.timestamp - updatedAt > MAX_STALE_SECONDS) revert StalePrice();

        uint8 feedDecimals = chainlinkFeed.decimals();
        uint256 rawPrice = uint256(answer);
        if (feedDecimals < 8) {
            newPrice = rawPrice * (10 ** (8 - feedDecimals));
        } else if (feedDecimals > 8) {
            newPrice = rawPrice / (10 ** (feedDecimals - 8));
        } else {
            newPrice = rawPrice;
        }

        uint256 oldPrice = currentPrice;
        currentPrice = newPrice;
        lastUpdatedAt = block.timestamp;
        stressMode = false;

        emit PriceUpdated(baseAsset, oldPrice, newPrice, block.timestamp, false);
    }

    /// @notice Simulates a sudden percentage price drop in basis points to trigger reactive rescues.
    function simulatePriceDrop(uint256 dropBps) external {
        if (!allowPublicSimulation && msg.sender != owner()) revert SimulationDisabled();
        if (dropBps == 0 || dropBps >= 9500) revert InvalidDropBps();

        uint256 oldPrice = currentPrice;
        uint256 newPrice = (oldPrice * (10_000 - dropBps)) / 10_000;
        if (newPrice == 0) revert InvalidPrice();

        currentPrice = newPrice;
        lastUpdatedAt = block.timestamp;
        stressMode = true;

        emit PriceUpdated(baseAsset, oldPrice, newPrice, block.timestamp, true);
    }

    /// @notice Sets an explicit simulated price in 8-decimal USD format.
    function setSimulatedPrice(uint256 newPrice) external {
        if (!allowPublicSimulation && msg.sender != owner()) revert SimulationDisabled();
        if (newPrice == 0) revert InvalidPrice();

        uint256 oldPrice = currentPrice;
        currentPrice = newPrice;
        lastUpdatedAt = block.timestamp;
        stressMode = true;

        emit PriceUpdated(baseAsset, oldPrice, newPrice, block.timestamp, true);
    }
}
