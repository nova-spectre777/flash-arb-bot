
const { ethers } = require("ethers");
const config = require("./config");
const { TOKENS, DEXES, TRADE_SIZES } = require("./discovery-config");
const { discoverPools, buildRoutes } = require("./discovery");
const { getEthUsdPrice, scanPair } = require("./scanner");
const { maybeExecute } = require("./executor");

async function main() {
  if (config.dryRun) {
    throw new Error("Set DRY_RUN=false to enable live execution.");
  }

  if (!config.privateKey || !config.contractAddress) {
    throw new Error("Missing wallet or executor configuration.");
  }

  const provider = new ethers.JsonRpcProvider(config.rpcUrl);
  const wallet = new ethers.Wallet(config.privateKey, provider);
  const network = await provider.getNetwork();

  if (network.chainId !== 42161n) {
    throw new Error("Wrong network: Arbitrum One required.");
  }

  const executor = new ethers.Contract(
    config.contractAddress,
    require("./abis").FLASH_ARB_EXECUTOR_ABI,
    wallet
  );

  const owner = await executor.owner();

  if (owner.toLowerCase() !== wallet.address.toLowerCase()) {
    throw new Error("Signing wallet is not the contract owner.");
  }

  console.log("LIVE EXECUTION ENABLED");
  console.log("Wallet:", wallet.address);
  console.log("Executor:", config.contractAddress);

  const feeData = await provider.getFeeData();
  const gasPriceWei = feeData.gasPrice ?? feeData.maxFeePerGas;

  const ethUsdPrice = await getEthUsdPrice(
    provider,
    config.ethUsdRoute
  ).catch(() => null);

  if (ethUsdPrice === null) {
    throw new Error("ETH/USD price unavailable. Refusing live execution.");
  }

  const pools = await discoverPools(
    provider,
    Object.values(TOKENS),
    DEXES
  );

  const routes = buildRoutes(
    pools,
    Object.values(TOKENS),
    TRADE_SIZES
  );

  console.log(`Discovered ${pools.length} pools and ${routes.length} routes.`);

  for (const pair of routes) {
    const results = await scanPair({
      provider,
      pair,
      config,
      gasPriceWei,
      ethUsdPrice
    });

    for (const opportunity of results) {
      if (opportunity.error || !opportunity.isOpportunity) continue;

      console.log(
        "Candidate:",
        pair.label,
        "Net USD:",
        opportunity.netProfitUsd
      );

      await maybeExecute({
        opportunity,
        provider,
        config
      });
    }
  }
}

main().catch(error => {
  console.error("LIVE BOT ERROR:", error);
  process.exitCode = 1;
});
