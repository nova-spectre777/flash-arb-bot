const { ethers } = require("ethers");
const config = require("./config");
const { TOKENS, DEXES, TRADE_SIZES } = require("./discovery-config");
const { discoverPools, buildRoutes } = require("./discovery");
const { getEthUsdPrice, scanPair } = require("./scanner");

async function main() {
  // Pin the network to Arbitrum to avoid repeated eth_chainId probes from ethers.
  // Single-request mode also avoids oversized JSON-RPC batches on constrained RPC plans.
  const networkConfig = { chainId: Number(config.chainId), name: "arbitrum-one" };
  const provider = new ethers.JsonRpcProvider(config.rpcUrl, networkConfig, {
    staticNetwork: true,
    batchMaxCount: 1,
  });

  const network = await provider.getNetwork();
  if (network.chainId !== config.chainId) {
    throw new Error(`Wrong network: expected 42161, received ${network.chainId}`);
  }

  const block = await provider.getBlockNumber();
  const feeData = await provider.getFeeData();
  const gasPriceWei = feeData.gasPrice ?? feeData.maxFeePerGas;
  if (gasPriceWei === null) throw new Error("RPC did not return a usable gas price.");

  let ethUsdPrice = null;
  try {
    ethUsdPrice = await getEthUsdPrice(provider, config.ethUsdRoute);
  } catch (error) {
    console.warn("ETH/USD price unavailable; USD profit will remain unknown:", error.message);
  }

  const tokens = Object.values(TOKENS);
  const pools = await discoverPools(provider, tokens, DEXES);
  const routes = buildRoutes(pools, tokens, TRADE_SIZES);

  console.log(JSON.stringify({
    mode: "READ_ONLY",
    chainId: Number(network.chainId),
    block,
    discoveredPools: pools.length,
    candidateRoutes: routes.length,
    gasPriceWei: gasPriceWei.toString(),
    ethUsdPrice,
    ethUsdSource: ethUsdPrice === null ? null : (config.ethUsdRoute ? "configured DEX route or Chainlink fallback" : "Chainlink ETH/USD"),
    transactionSigning: false,
    transactionSubmission: false,
  }, null, 2));

  let successfulQuotes = 0;
  let failedQuotes = 0;
  for (const pair of routes) {
    const results = await scanPair({ provider, pair, config, gasPriceWei, ethUsdPrice });
    for (const result of results) {
      if (result.error) {
        failedQuotes++;
        console.warn("QUOTE_ERROR", pair.label, result.tradeSizeHuman, result.error);
        continue;
      }
      successfulQuotes++;
      console.log("QUOTE", JSON.stringify({
        route: pair.label,
        tradeSize: result.tradeSizeHuman,
        grossProfitRaw: result.grossProfit.toString(),
        premiumRaw: result.premium.toString(),
        estimatedGasCostUsd: result.gasCostUsd,
        estimatedGrossProfitUsd: result.grossProfitUsd,
        estimatedNetProfitUsd: result.netProfitUsd,
        quoteOnly: true,
        executable: false,
      }));
    }
  }

  console.log("SCAN_SUMMARY", JSON.stringify({
    successfulQuotes,
    failedQuotes,
    ethUsdPriceAvailable: ethUsdPrice !== null,
    mode: "READ_ONLY",
    executable: false,
  }));
}

main().catch(error => {
  console.error("READ_ONLY_SCANNER_ERROR:", error);
  process.exitCode = 1;
});
