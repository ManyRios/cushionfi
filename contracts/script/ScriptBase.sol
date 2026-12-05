// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script } from "forge-std/Script.sol";

/// @title ScriptBase
/// @notice Shared script helper supporting PRIVATE_KEY with or without an 0x prefix.
abstract contract ScriptBase is Script {
    function _loadPrivateKey() internal view returns (uint256) {
        string memory pkStr = vm.envString("PRIVATE_KEY");
        bytes memory pkBytes = bytes(pkStr);
        if (pkBytes.length >= 2 && pkBytes[0] == "0" && (pkBytes[1] == "x" || pkBytes[1] == "X")) {
            return vm.parseUint(pkStr);
        }
        return vm.parseUint(string.concat("0x", pkStr));
    }
}
