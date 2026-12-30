
 // SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {FlashLoanSimpleReceiverBase} from "@aave/core-v3/contracts/flashloan/base/FlashLoanSimpleReceiverBase.sol";
import {IPoolAddressesProvider} from "@aave/core-v3/contracts/interfaces/IPoolAddressesProvider.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IUniswapV2Router02Like} from "./interfaces/IUniswapV2Router02Like.sol";
import {ISwapRouterV3Like} from "./interfaces/ISwapRouterV3Like.sol";

contract FlashArbExecutor is
    FlashLoanSimpleReceiverBase,
    Ownable,
    ReentrancyGuard
{
    using SafeERC20 for IERC20;

    enum DexKind {
        V2,
        V3
    }

    struct Leg {
        DexKind kind;
        address router;
        address tokenOut;
        uint24 v3Fee;
        uint256 minAmountOut;
    }

    struct ArbParams {
        Leg leg1;
        Leg leg2;
        uint256 minProfit;
        uint256 deadline;
    }

    mapping(address => bool) public allowedRouters;
    bool private flashLoanActive;

    event RouterPermissionChanged(address indexed router, bool allowed);

    event ArbitrageExecuted(
        address indexed initiator,
        address indexed borrowedToken,
        uint256 amountBorrowed,
        uint256 premium,
        uint256 profit
    );

    constructor(address addressesProvider, address initialOwner)
        FlashLoanSimpleReceiverBase(
            IPoolAddressesProvider(addressesProvider)
        )
        Ownable(initialOwner)
    {}

    function setRouterAllowed(
        address router,
        bool allowed
    ) external onlyOwner {
        require(router != address(0), "ZERO_ROUTER");

        allowedRouters[router] = allowed;

        emit RouterPermissionChanged(router, allowed);
    }

    function startArbitrage(
        address borrowedToken,
        uint256 amount,
        ArbParams calldata params
    ) external onlyOwner nonReentrant {
        require(!flashLoanActive, "ACTIVE_LOAN");
        require(borrowedToken != address(0), "ZERO_ASSET");
        require(amount > 0, "ZERO_AMOUNT");
        require(block.timestamp <= params.deadline, "EXPIRED");

        require(params.leg1.tokenOut != address(0), "ZERO_INTERMEDIATE");
        require(
            params.leg1.tokenOut != borrowedToken,
            "INVALID_INTERMEDIATE"
        );
        require(
            params.leg2.tokenOut == borrowedToken,
            "INVALID_FINAL_TOKEN"
        );
        require(params.minProfit > 0, "ZERO_MIN_PROFIT");

        require(
            allowedRouters[params.leg1.router],
            "ROUTER1_NOT_ALLOWED"
        );
        require(
            allowedRouters[params.leg2.router],
            "ROUTER2_NOT_ALLOWED"
        );

        flashLoanActive = true;

        POOL.flashLoanSimple(
            address(this),
            borrowedToken,
            amount,
            abi.encode(params),
            0
        );

        flashLoanActive = false;
    }

    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external override returns (bool) {
        require(msg.sender == address(POOL), "CALLER_NOT_POOL");
        require(initiator == address(this), "BAD_INITIATOR");
        require(flashLoanActive, "NO_ACTIVE_LOAN");

        ArbParams memory arb = abi.decode(params, (ArbParams));

        require(block.timestamp <= arb.deadline, "EXPIRED");
        require(arb.leg2.tokenOut == asset, "BAD_FINAL_ASSET");

        require(
            allowedRouters[arb.leg1.router],
            "ROUTER1_NOT_ALLOWED"
        );
        require(
            allowedRouters[arb.leg2.router],
            "ROUTER2_NOT_ALLOWED"
        );

        uint256 intermediateOut = _swap(
            arb.leg1,
            asset,
            amount
        );

        uint256 finalOut = _swap(
            arb.leg2,
            arb.leg1.tokenOut,
            intermediateOut
        );

        uint256 totalOwed = amount + premium;

        require(
            finalOut >= totalOwed + arb.minProfit,
            "NOT_PROFITABLE"
        );

        uint256 profit = finalOut - totalOwed;

        IERC20(asset).forceApprove(address(POOL), 0);
        IERC20(asset).forceApprove(address(POOL), totalOwed);

        if (profit > 0) {
            IERC20(asset).safeTransfer(owner(), profit);
        }

        emit ArbitrageExecuted(
            initiator,
            asset,
            amount,
            premium,
            profit
        );

        return true;
    }

    function _swap(
        Leg memory leg,
        address tokenIn,
        uint256 amountIn
    ) internal returns (uint256) {
        require(allowedRouters[leg.router], "ROUTER_NOT_ALLOWED");
        require(leg.router != address(0), "ZERO_ROUTER");
        require(leg.tokenOut != address(0), "ZERO_OUTPUT");
        require(tokenIn != leg.tokenOut, "IDENTICAL_TOKENS");
        require(leg.minAmountOut > 0, "ZERO_MIN_OUTPUT");

        IERC20 inputToken = IERC20(tokenIn);
        IERC20 outputToken = IERC20(leg.tokenOut);

        uint256 balanceBefore = outputToken.balanceOf(address(this));

        inputToken.forceApprove(leg.router, 0);
        inputToken.forceApprove(leg.router, amountIn);

        if (leg.kind == DexKind.V2) {
            address[] memory path = new address[](2);

            path[0] = tokenIn;
            path[1] = leg.tokenOut;

            IUniswapV2Router02Like(leg.router)
                .swapExactTokensForTokens(
                    amountIn,
                    leg.minAmountOut,
                    path,
                    address(this),
                    block.timestamp
                );
        } else {
            require(
                leg.v3Fee == 100 ||
                leg.v3Fee == 500 ||
                leg.v3Fee == 3000 ||
                leg.v3Fee == 10000,
                "INVALID_V3_FEE"
            );

            ISwapRouterV3Like.ExactInputSingleParams memory p =
                ISwapRouterV3Like.ExactInputSingleParams({
                    tokenIn: tokenIn,
                    tokenOut: leg.tokenOut,
                    fee: leg.v3Fee,
                    recipient: address(this),
                    amountIn: amountIn,
                    amountOutMinimum: leg.minAmountOut,
                    sqrtPriceLimitX96: 0
                });

            ISwapRouterV3Like(leg.router).exactInputSingle(p);
        }

        inputToken.forceApprove(leg.router, 0);

        uint256 balanceAfter = outputToken.balanceOf(address(this));

        require(balanceAfter >= balanceBefore, "BAD_OUTPUT_BALANCE");

        uint256 actualOut = balanceAfter - balanceBefore;

        require(
            actualOut >= leg.minAmountOut,
            "INSUFFICIENT_OUTPUT"
        );

        return actualOut;
    }

    function sweepToken(
        address token,
        address to
    ) external onlyOwner {
        require(token != address(0), "ZERO_TOKEN");
        require(to != address(0), "ZERO_RECIPIENT");

        IERC20(token).safeTransfer(
            to,
            IERC20(token).balanceOf(address(this))
        );
    }

    function sweepNative(
        address payable to
    ) external onlyOwner {
        require(to != address(0), "ZERO_RECIPIENT");

        (bool success,) = to.call{
            value: address(this).balance
        }("");

        require(success, "NATIVE_SWEEP_FAILED");
    }

    receive() external payable {}
}
