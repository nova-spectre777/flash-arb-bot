
const { ethers } = require("ethers");
const { quoteLeg, quoteV2, quoteV3 } = require("./prices");

const BPS_DENOMINATOR = 10000n;
const ETH_USD_FEED = "0x639Fe6ab55C921f74e7fac1ee960C0B6293ba612";
const ARBITRUM_SEQUENCER_FEED = "0xFdB631F5EE196F0ed6FAa767959853A9F217697D";
const CHAINLINK_ABI = [
  "function decimals() view returns (uint8)",
  "function latestRoundData() view returns (uint80 roundId,int256 answer,uint256 startedAt,uint256 updatedAt,uint80 answeredInRound)"
];
const SEQUENCER_GRACE_PERIOD_SECONDS = 3600;
const DEFAULT_ORACLE_MAX_AGE_SECONDS = 3600;

async function getChainlinkEthUsdPrice(provider, maxAgeSeconds = DEFAULT_ORACLE_MAX_AGE_SECONDS) {
  const sequencer = new ethers.Contract(ARBITRUM_SEQUENCER_FEED, CHAINLINK_ABI, provider);
  const [, status, startedAt] = await sequencer.latestRoundData();
  const now = BigInt(Math.floor(Date.now() / 1000));

  if (status !== 0n) throw new Error("Arbitrum sequencer is down; refusing price data.");
  if (startedAt === 0n) throw new Error("Arbitrum sequencer uptime feed is not initialized.");
  if (now < startedAt || now - startedAt <= BigInt(SEQUENCER_GRACE_PERIOD_SECONDS)) {
    throw new Error("Arbitrum sequencer recovery grace period has not elapsed.");
  }

  const feed = new ethers.Contract(ETH_USD_FEED, CHAINLINK_ABI, provider);
  const [decimals, round] = await Promise.all([feed.decimals(), feed.latestRoundData()]);
  const [roundId, answer, , updatedAt, answeredInRound] = round;

  if (answer <= 0n) throw new Error("Chainlink ETH/USD returned a non-positive answer.");
  if (updatedAt === 0n || answeredInRound < roundId) {
    throw new Error("Chainlink ETH/USD round is incomplete.");
  }
  if (now < updatedAt || now - updatedAt > BigInt(maxAgeSeconds)) {
    throw new Error("Chainlink ETH/USD answer is stale.");
  }

  const price = Number(ethers.formatUnits(answer, Number(decimals)));
  if (!Number.isFinite(price) || price <= 0) throw new Error("Invalid Chainlink ETH/USD price.");
  return price;
}

async function getEthUsdPrice(provider, ethUsdRoute, maxAgeSeconds = DEFAULT_ORACLE_MAX_AGE_SECONDS) {
  if (ethUsdRoute) {
    try {
      const oneEth = ethers.parseUnits("1", 18);
      const out = ethUsdRoute.kind === "V2"
        ? await quoteV2(provider, ethUsdRoute.router, ethUsdRoute.weth, ethUsdRoute.usdc, oneEth)
        : await quoteV3(provider, ethUsdRoute.router, ethUsdRoute.weth, ethUsdRoute.usdc, ethUsdRoute.fee, oneEth);
      const price = Number(ethers.formatUnits(out, ethUsdRoute.usdcDecimals));
      if (Number.isFinite(price) && price > 0) return price;
      throw new Error("Invalid ETH/USD DEX quote");
    } catch (error) {
      console.warn("Configured ETH/USD DEX route failed; trying Chainlink:", error.message);
    }
  }
  return getChainlinkEthUsdPrice(provider, maxAgeSeconds);
}

function estimateGasCostUsd({ gasPriceWei, gasLimit, gasPriceBufferPct, ethUsdPrice }) {
  if (ethUsdPrice === null) return null;
  const bufferedGasPrice = (BigInt(gasPriceWei) * BigInt(100 + gasPriceBufferPct)) / 100n;
  const gasCostWei = bufferedGasPrice * BigInt(gasLimit);
  return Number(ethers.formatUnits(gasCostWei, 18)) * ethUsdPrice;
}

function profitInUsd(profitTokenUnits, borrowedToken, ethUsdPrice) {
  const amount = Number(ethers.formatUnits(profitTokenUnits, borrowedToken.decimals));
  if (borrowedToken.isStable) return amount;
  if (borrowedToken.isWeth && ethUsdPrice !== null) return amount * ethUsdPrice;
  return null;
}

function isRateLimitError(error) {
  const message = [error?.message, error?.shortMessage, error?.info?.error?.message, error?.error?.message]
    .filter(Boolean).join(" ");
  return /429|compute units per second|rate.?limit|too many requests/i.test(message);
}

async function quoteWithRetry(provider, leg, tokenIn, amountIn, attempts = 4) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await quoteLeg(provider, leg, tokenIn, amountIn);
    } catch (error) {
      if (!isRateLimitError(error) || attempt >= attempts - 1) throw error;
      const delayMs = 500 * (2 ** attempt);
      console.warn("RPC_RATE_LIMIT retrying quote", JSON.stringify({ attempt: attempt + 1, delayMs }));
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
}

async function scanTradeSize({ provider, pair, tradeSizeHuman, config, gasPriceWei, ethUsdPrice }) {
  const amountIn = ethers.parseUnits(tradeSizeHuman, pair.borrowedToken.decimals);
  const intermediateOut = await quoteWithRetry(provider, pair.legOut, pair.borrowedToken.address, amountIn);
  const finalOut = await quoteWithRetry(provider, pair.legBack, pair.intermediateToken.address, intermediateOut);
  const premium = (amountIn * BigInt(config.aaveFlashLoanPremiumBps)) / BPS_DENOMINATOR;
  const owed = amountIn + premium;
  const grossProfit = finalOut - owed;
  const gasCostUsd = estimateGasCostUsd({
    gasPriceWei, gasLimit: config.gasLimitEstimate,
    gasPriceBufferPct: config.gasPriceBufferPct, ethUsdPrice
  });
  const grossProfitUsd = profitInUsd(grossProfit, pair.borrowedToken, ethUsdPrice);
  const netProfitUsd = grossProfitUsd !== null && gasCostUsd !== null
    ? grossProfitUsd - gasCostUsd : null;
  const isOpportunity = grossProfit > 0n && netProfitUsd !== null && netProfitUsd >= config.minProfitUsd;

  return {
    pair, tradeSizeHuman, amountIn, intermediateOut, finalOut, premium, owed,
    grossProfit, grossProfitUsd, gasCostUsd, netProfitUsd, isOpportunity
  };
}

async function scanPair({ provider, pair, config, gasPriceWei, ethUsdPrice }) {
  const results = [];
  for (const tradeSizeHuman of pair.tradeSizes) {
    try {
      results.push(await scanTradeSize({
        provider, pair, tradeSizeHuman, config, gasPriceWei, ethUsdPrice
      }));
    } catch (err) {
      results.push({ pair, tradeSizeHuman, error: err.message, isOpportunity: false });
    }
  }
  return results.sort((a, b) => {
    if (a.error) return 1;
    if (b.error) return -1;
    return (b.netProfitUsd ?? -Infinity) - (a.netProfitUsd ?? -Infinity);
  });
}

module.exports = {
  getEthUsdPrice, getChainlinkEthUsdPrice, scanTradeSize, scanPair,
  estimateGasCostUsd, profitInUsd, isRateLimitError
};
