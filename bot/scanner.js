
const { ethers } = require("ethers");
const { quoteLeg, quoteV2, quoteV3 } = require("./prices");

const BPS_DENOMINATOR = 10000n;

async function getEthUsdPrice(provider, ethUsdRoute) {
  if (!ethUsdRoute) return null;

  const oneEth = ethers.parseUnits("1", 18);

  const out =
    ethUsdRoute.kind === "V2"
      ? await quoteV2(
          provider,
          ethUsdRoute.router,
          ethUsdRoute.weth,
          ethUsdRoute.usdc,
          oneEth
        )
      : await quoteV3(
          provider,
          ethUsdRoute.router,
          ethUsdRoute.weth,
          ethUsdRoute.usdc,
          ethUsdRoute.fee,
          oneEth
        );

  const price = Number(
    ethers.formatUnits(out, ethUsdRoute.usdcDecimals)
  );

  if (!Number.isFinite(price) || price <= 0) {
    throw new Error("Invalid ETH/USD quote");
  }

  return price;
}

function estimateGasCostUsd({
  gasPriceWei,
  gasLimit,
  gasPriceBufferPct,
  ethUsdPrice,
}) {
  if (ethUsdPrice === null) return null;

  const bufferedGasPrice =
    (BigInt(gasPriceWei) *
      BigInt(100 + gasPriceBufferPct)) / 100n;

  const gasCostWei =
    bufferedGasPrice * BigInt(gasLimit);

  return (
    Number(ethers.formatUnits(gasCostWei, 18)) *
    ethUsdPrice
  );
}

function profitInUsd(profitTokenUnits, borrowedToken, ethUsdPrice) {
  const amount = Number(
    ethers.formatUnits(
      profitTokenUnits,
      borrowedToken.decimals
    )
  );

  if (borrowedToken.isStable) return amount;

  if (borrowedToken.isWeth && ethUsdPrice !== null) {
    return amount * ethUsdPrice;
  }

  return null;
}

async function scanTradeSize({
  provider,
  pair,
  tradeSizeHuman,
  config,
  gasPriceWei,
  ethUsdPrice,
}) {
  const amountIn = ethers.parseUnits(
    tradeSizeHuman,
    pair.borrowedToken.decimals
  );

  const intermediateOut = await quoteLeg(
    provider,
    pair.legOut,
    pair.borrowedToken.address,
    amountIn
  );

  const finalOut = await quoteLeg(
    provider,
    pair.legBack,
    pair.intermediateToken.address,
    intermediateOut
  );

  const premium =
    (amountIn * BigInt(config.aaveFlashLoanPremiumBps)) /
    BPS_DENOMINATOR;

  const owed = amountIn + premium;
  const grossProfit = finalOut - owed;

  const gasCostUsd = estimateGasCostUsd({
    gasPriceWei,
    gasLimit: config.gasLimitEstimate,
    gasPriceBufferPct: config.gasPriceBufferPct,
    ethUsdPrice,
  });

  const grossProfitUsd = profitInUsd(
    grossProfit,
    pair.borrowedToken,
    ethUsdPrice
  );

  const netProfitUsd =
    grossProfitUsd !== null && gasCostUsd !== null
      ? grossProfitUsd - gasCostUsd
      : null;

  // Fail closed: never call an opportunity profitable
  // when its USD gas cost cannot be calculated.
  const isOpportunity =
    grossProfit > 0n &&
    netProfitUsd !== null &&
    netProfitUsd >= config.minProfitUsd;

  return {
    pair,
    tradeSizeHuman,
    amountIn,
    intermediateOut,
    finalOut,
    premium,
    owed,
    grossProfit,
    grossProfitUsd,
    gasCostUsd,
    netProfitUsd,
    isOpportunity,
  };
}

async function scanPair({
  provider,
  pair,
  config,
  gasPriceWei,
  ethUsdPrice,
}) {
  const results = [];

  for (const tradeSizeHuman of pair.tradeSizes) {
    try {
      results.push(
        await scanTradeSize({
          provider,
          pair,
          tradeSizeHuman,
          config,
          gasPriceWei,
          ethUsdPrice,
        })
      );
    } catch (err) {
      results.push({
        pair,
        tradeSizeHuman,
        error: err.message,
        isOpportunity: false,
      });
    }
  }

  return results.sort((a, b) => {
    if (a.error) return 1;
    if (b.error) return -1;

    const aProfit = a.netProfitUsd ?? -Infinity;
    const bProfit = b.netProfitUsd ?? -Infinity;

    return bProfit - aProfit;
  });
}

module.exports = {
  getEthUsdPrice,
  scanTradeSize,
  scanPair,
};
