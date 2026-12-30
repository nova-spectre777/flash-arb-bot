
require("dotenv").config();

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

function optionalString(name, fallback) {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
}

function optionalNumber(name, fallback) {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : Number(value);
}

function loadEthUsdRoute() {
  const raw = process.env.ETH_USD_ROUTE_JSON;
  if (!raw) return null;
  return JSON.parse(raw);
}

module.exports = {
  rpcUrl: required("ARBITRUM_RPC_URL"),
  dryRun: optionalString("DRY_RUN", "true").toLowerCase() !== "false",
  privateKey: process.env.PRIVATE_KEY,
  contractAddress: process.env.CONTRACT_ADDRESS,

  aaveFlashLoanPremiumBps: BigInt(optionalNumber("AAVE_FLASH_LOAN_PREMIUM_BPS", 5)),
  minProfitUsd: optionalNumber("MIN_PROFIT_USD", 5),
  minProfitBufferBps: BigInt(optionalNumber("MIN_PROFIT_BUFFER_BPS", 5000)),
  slippageBps: BigInt(optionalNumber("SLIPPAGE_BPS", 50)),

  gasLimitEstimate: BigInt(optionalNumber("GAS_LIMIT_ESTIMATE", 700000)),
  gasPriceBufferPct: optionalNumber("GAS_PRICE_BUFFER_PCT", 20),

  ethUsdRoute: loadEthUsdRoute()
};
