//SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "./DeployHelpers.s.sol";

/// @notice Main deployment script. The Guardify deployment is added in the deploy PR.
contract DeployScript is ScaffoldETHDeploy {
    function run() external ScaffoldEthDeployerRunner { }
}
