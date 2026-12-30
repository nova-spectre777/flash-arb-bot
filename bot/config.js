require("dotenv").config();

function optional(name, fallback) { return process.env[name] || fallback; }
function number(name, fallback) {
  const parsed = Number(optional(name, String(fallback)));
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`Invalid non-negative number: ${name}`);
  return parsed;
}
function loadJson(name) {
  const raw = process.env[name];
  if (!raw) return null;
  try { return JSON.parse(raw); }
  catch { throw new Error(`Invalid JSON in environment variable: ${name}`); }
}
const rpcUrl = process.env.ARBITRUM_RPC_URL || process.env.RPC_URL;
if (!rpcUrl) throw new Error("Missing ARBITRUM_RPC_URL (or legacy RPC_URL).");

// This build is deliberately read-only; no environment value can enable signing.
module.exports = Object.freeze({
  rpcUrl, chainId: 42161n, executionEnabled: false, dryRun: true,
  aaveFlashLoanPremiumBps: BigInt(number("AAVE_FLASH_LOAN_PREMIUM_BPS", 5)),
  minProfitUsd: number("MIN_PROFIT_USD", 5),
  slippageBps: BigInt(number("SLIPPAGE_BPS", 50)),
  gasLimitEstimate: BigInt(number("GAS_LIMIT_ESTIMATE", 700000)),
  gasPriceBufferPct: number("GAS_PRICE_BUFFER_PCT", 20),
  ethUsdRoute: loadJson("ETH_USD_ROUTE_JSON"),
});
