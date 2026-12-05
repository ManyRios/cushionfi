// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { console2 } from "forge-std/Script.sol";
import { ScriptBase } from "./ScriptBase.sol";
import { BufferReactive } from "../src/reactive/BufferReactive.sol";

/// @title WireProtocol
/// @notice Registers event subscriptions on BufferReactive after destination contracts are deployed.
contract WireProtocol is ScriptBase {
    function run() external {
        uint256 deployerKey = _loadPrivateKey();
        address reactiveAddr = vm.envAddress("BUFFER_REACTIVE_ADDRESS");
        address oracleAddr = vm.envAddress("ORACLE_ADDRESS");
        address vaultAddr = vm.envAddress("BUFFER_VAULT_ADDRESS");

        vm.startBroadcast(deployerKey);
        BufferReactive(payable(reactiveAddr)).configureSubscriptions(oracleAddr, vaultAddr);
        vm.stopBroadcast();

        console2.log("[wire] Subscriptions configured for oracle:", oracleAddr);
        console2.log("[wire] Subscriptions configured for vault:", vaultAddr);
    }
}
