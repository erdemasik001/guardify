// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { AgentWallet } from "../../contracts/AgentWallet.sol";

/// @dev 6-decimal stand-in for Base Sepolia USDC.
contract MockUSDC is ERC20 {
    constructor() ERC20("USDC", "USDC") { }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @dev Plain call target. Accepts ETH and records the last call.
contract Echo {
    uint256 public calls;
    uint256 public lastValue;

    event Pinged(address caller, uint256 value);

    function ping() external payable {
        calls++;
        lastValue = msg.value;
        emit Pinged(msg.sender, msg.value);
    }

    receive() external payable { }

    fallback() external payable {
        calls++;
    }
}

/// @dev Pulls `amount` (or any amount it is told) from the caller using the caller's allowance.
contract Puller {
    function pull(IERC20 token, uint256 amount) external {
        token.transferFrom(msg.sender, address(this), amount);
    }
}

/// @dev Re-enters the wallet while it is calling this contract. Must be the wallet's agent to get that far.
contract ReentrantTarget {
    AgentWallet public wallet;
    address public token;
    bool public viaExecute;

    function configure(AgentWallet wallet_, address token_, bool viaExecute_) external {
        wallet = wallet_;
        token = token_;
        viaExecute = viaExecute_;
    }

    function attack(uint256 amount) external {
        wallet.executeWithToken(address(this), token, amount, abi.encodeCall(this.onCall, ()));
    }

    function onCall() external {
        if (viaExecute) wallet.execute(address(this), 0, abi.encodeCall(this.noop, ()));
        else wallet.pay(token, address(0xBEEF), 1, bytes32(0));
    }

    function noop() external { }
}

/// @dev Minimal implementation for EIP-7702 delegation and ERC1967 proxies.
contract SimpleImpl {
    uint256 public value;

    function setValue(uint256 v) external {
        value = v;
    }
}
