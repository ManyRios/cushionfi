// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { console2 } from "forge-std/Script.sol";
import { ScriptBase } from "./ScriptBase.sol";
import { BufferReactive } from "../src/reactive/BufferReactive.sol";

/// @title DeployReactive
/// @notice Deploys BufferReactive on Reactive Lasna (chainId 5318007) funded with lREACT.
contract DeployReactive is ScriptBase {
    uint256 internal constant BASE_SEPOLIA_CHAIN_ID = 84532;

    function run() external returns (BufferReactive reactive) {
        uint256 deployerKey = _loadPrivateKey();
        address deployer = vm.addr(deployerKey);

        uint256 originChainId = vm.envOr("ORIGIN_CHAIN_ID", BASE_SEPOLIA_CHAIN_ID);
        uint256 destinationChainId = vm.envOr("DESTINATION_CHAIN_ID", BASE_SEPOLIA_CHAIN_ID);
        uint64 callbackGasLimit = uint64(vm.envOr("CALLBACK_GAS_LIMIT", uint256(900_000)));
        uint256 reactiveFundingWei = vm.envOr("REACTIVE_FUNDING_WEI", uint256(0.5 ether));

        vm.startBroadcast(deployerKey);
        reactive = new BufferReactive{ value: reactiveFundingWei }(
            deployer,
            originChainId,
            destinationChainId,
            callbackGasLimit
        );
        vm.stopBroadcast();

        console2.log("[deploy] BufferReactive deployed at:", address(reactive));
    }
}
