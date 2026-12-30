# flash-arb-bot

Read-only Arbitrum One DEX market monitor and Solidity/Hardhat study project.

> **Safety notice:** this branch intentionally does not sign, deploy, or submit blockchain transactions. It contains no wallet/private-key configuration. Profit figures are indicative quotes, not guaranteed or executable returns. This project is unaudited and is not a recommendation to trade.

## Current capabilities

- Connects to Arbitrum One (chain ID 42161) through a read-only JSON-RPC endpoint.
- Discovers configured Camelot V2 pairs and Uniswap V3 pools for the token list in `bot/discovery-config.js`.
- Reads Camelot V2 router quotes and Uniswap V3 QuoterV2 quotes.
- Estimates the configured Aave flash-loan premium and gas cost, and reports indicative gross/net USD figures when an ETH/USD quote route is configured.
- Can run on a GitHub Actions schedule without a local computer or wallet.
- Keeps transaction signing and submission disabled in `bot/config.js`, `bot/index.js`, and `bot/executor.js`.

## Important limitations

- A quote is not a guarantee of execution price. Pool state, fees, MEV, price impact, reverts and gas can change before a transaction is mined.
- `GAS_LIMIT_ESTIMATE` is a configurable estimate, not an on-chain gas simulation of a full flash-loan transaction.
- `AAVE_FLASH_LOAN_PREMIUM_BPS` is an assumption used for reporting. The live Aave pool configuration is authoritative and may change.
- Pool discovery covers only the explicitly configured tokens and fee tiers; it is not a chain-wide indexer.
- The Solidity executor and mock-based tests are retained for code review and local educational testing. They have not been professionally audited or validated against a live Arbitrum fork.
- No mainnet deployment workflow is provided in this safety-focused branch.

## Run the read-only scanner

1. Add a repository Actions secret named `ARBITRUM_RPC_URL` containing an Arbitrum One read-only RPC URL. The public endpoint in `.env.example` is a fallback for local use, not a reliability guarantee.
2. Optionally configure repository Actions variables: `AAVE_FLASH_LOAN_PREMIUM_BPS`, `MIN_PROFIT_USD`, `SLIPPAGE_BPS`, `GAS_LIMIT_ESTIMATE`, `GAS_PRICE_BUFFER_PCT`, and `ETH_USD_ROUTE_JSON`.
3. Open **Actions → Read-only Arbitrum market scan → Run workflow**. The workflow also runs approximately every ten minutes.
4. Inspect the job logs for discovered pools, routes, quote errors and indicative profit estimates.

For local development:

```bash
npm ci
cp .env.example .env
npm run scan
```

The scanner requires `ARBITRUM_RPC_URL` (or the legacy `RPC_URL`) and validates that the endpoint reports chain ID 42161.

## Tests and CI

```bash
npm ci
npm run compile
npm test
npm audit --audit-level=high
```

GitHub Actions runs compilation, the existing Hardhat test suite, a read-only safety guard and a dependency audit. The tests currently use local mocks; they are **not** Arbitrum fork tests.

## Protocol references

Deployment addresses should always be rechecked against official documentation before any future integration work:

- [Aave V3 Arbitrum address book](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Arbitrum.sol)
- [Camelot Arbitrum One deployments](https://docs.camelot.exchange/contracts/arbitrum/one-mainnet)
- [Uniswap V3 Arbitrum deployments](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-arbitrum-deployments)

## License

[MIT](LICENSE)
