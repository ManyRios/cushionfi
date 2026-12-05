// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/interfaces/IPayable.sol";

/// @title ICallbackProxy
/// @notice Extends Reactive's IPayable with depositTo for funding callback reserves on destination chains.
interface ICallbackProxy is IPayable {
    function depositTo(address receiver) external payable;
}
