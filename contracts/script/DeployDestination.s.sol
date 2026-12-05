// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { console2 } from "forge-std/Script.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { ScriptBase } from "./ScriptBase.sol";
import { ICallbackProxy } from "../src/interfaces/ICallbackProxy.sol";
import { PriceOracleAdapter } from "../src/destination/PriceOracleAdapter.sol";
import { YieldVault } from "../src/destination/YieldVault.sol";
import { LendingMarket } from "../src/destination/LendingMarket.sol";
import { BufferVault } from "../src/destination/BufferVault.sol";

/// @title DeployDestination
/// @notice Deploys destination contracts on Base Sepolia wired to real WETH, Circle USDC, and Chainlink.
contract DeployDestination is ScriptBase {
    address internal constant BASE_SEPOLIA_CALLBACK_PROXY = 0xa6eA49Ed671B8a4dfCDd34E36b7a75Ac79B8A5a6;
    address internal constant BASE_SEPOLIA_WETH = 0x4200000000000000000000000000000000000006;
    address internal constant BASE_SEPOLIA_USDC = 0x036CbD53842c5426634e7929541eC2318f3dCF7e;
    address internal constant BASE_SEPOLIA_CHAINLINK_ETH_USD = 0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1;

    struct DeployConfig {
        address deployer;
        address reactiveSender;
        address treasury;
        address callbackProxy;
        address weth;
        address usdc;
        address chainlinkFeed;
        uint256 initialGasReserve;
    }

    function run()
        external
        returns (
            PriceOracleAdapter oracle,
            YieldVault yieldVault,
            LendingMarket market,
            BufferVault bufferVault
        )
    {
        uint256 deployerKey = _loadPrivateKey();
        address deployer = vm.addr(deployerKey);

        DeployConfig memory cfg = DeployConfig({
            deployer: deployer,
            reactiveSender: vm.envAddress("BUFFER_REACTIVE_ADDRESS"),
            treasury: vm.envOr("TREASURY_ADDRESS", deployer),
            callbackProxy: vm.envOr("CALLBACK_PROXY_ADDRESS", BASE_SEPOLIA_CALLBACK_PROXY),
            weth: vm.envOr("WETH_ADDRESS", BASE_SEPOLIA_WETH),
            usdc: vm.envOr("USDC_ADDRESS", BASE_SEPOLIA_USDC),
            chainlinkFeed: vm.envOr("CHAINLINK_ETH_USD", BASE_SEPOLIA_CHAINLINK_ETH_USD),
            initialGasReserve: vm.envOr("CALLBACK_RESERVE_WEI", uint256(0.01 ether))
        });

        vm.startBroadcast(deployerKey);

        oracle = new PriceOracleAdapter(cfg.deployer, cfg.weth, cfg.chainlinkFeed, 3000e8, true);
        // Sync live Chainlink price immediately if available on Base Sepolia.
        try oracle.syncChainlinkPrice() {} catch {}

        yieldVault = new YieldVault(IERC20(cfg.usdc), cfg.deployer, cfg.treasury, 1000);
        market = new LendingMarket(cfg.deployer, cfg.weth, cfg.usdc, address(oracle));
        bufferVault = new BufferVault{ value: cfg.initialGasReserve }(
            ICallbackProxy(payable(cfg.callbackProxy)),
            cfg.reactiveSender,
            cfg.deployer,
            address(market),
            address(yieldVault),
            cfg.treasury,
            80
        );
        market.setBufferVault(address(bufferVault));

        vm.stopBroadcast();

        console2.log("[deploy] PriceOracleAdapter:", address(oracle));
        console2.log("[deploy] YieldVault:", address(yieldVault));
        console2.log("[deploy] LendingMarket:", address(market));
        console2.log("[deploy] BufferVault:", address(bufferVault));
    }
}
