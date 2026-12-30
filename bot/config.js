// Safety-hardening update pending full patch.

require("dotenv").config();

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function optional(name, fallback) {
  return process.env[name] || fallback;
}

function number(name, fallback) {
  const value = optional(name, String(fallback));
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid number: ${name}`);
  }

  return parsed;
}

function loadEthUsdRoute() {
  const raw = process.env.ETH_USD_ROUTE_JSON;
  return raw ? JSON.parse(raw) : null;
}

module.exports = {
  rpcUrl: required("RPC_URL"),
  dryRun: optional("DRY_RUN", "true").toLowerCase() !== "false",

  privateKey: process.env.PRIVATE_KEY,
  contractAddress: process.env.CONTRACT_ADDRESS,

  aaveFlashLoanPremiumBps: BigInt(number("AAVE_FLASH_LOAN_PREMIUM_BPS", 5)),
  minProfitUsd: number("MIN_PROFIT_USD", 5),
  minProfitBufferBps: BigInt(number("MIN_PROFIT_BUFFER_BPS", 5000)),
  slippageBps: BigInt(number("SLIPPAGE_BPS", 50)),

  gasLimitEstimate: BigInt(number("GAS_LIMIT_ESTIMATE", 700000)),
  gasPriceBufferPct: number("GAS_PRICE_BUFFER_PCT", 20),

  ethUsdRoute: loadEthUsdRoute()
};
