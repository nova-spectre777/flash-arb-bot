
const { ethers } = require("ethers");

const V3_FACTORY_ABI = [
  "function getPool(address,address,uint24) view returns (address)"
];

const V2_FACTORY_ABI = [
  "function getPair(address,address) view returns (address)"
];

const V3_POOL_ABI = [
  "function liquidity() view returns (uint128)"
];

const V2_PAIR_ABI = [
  "function getReserves() view returns (uint112,uint112,uint32)",
  "function token0() view returns (address)",
  "function token1() view returns (address)"
];

const ZERO = ethers.ZeroAddress;

async function discoverPools(provider, tokens, dexes) {
  const pools = [];

  for (const dex of dexes) {
    const factory = new ethers.Contract(
      dex.factory,
      dex.kind === "V3" ? V3_FACTORY_ABI : V2_FACTORY_ABI,
      provider
    );

    for (let i = 0; i < tokens.length; i++) {
      for (let j = i + 1; j < tokens.length; j++) {
        const a = tokens[i];
        const b = tokens[j];

        try {
          if (dex.kind === "V3") {
            for (const fee of dex.fees) {
              const address = await factory.getPool(
                a.address,
                b.address,
                fee
              );

              if (address === ZERO) continue;

              const pool = new ethers.Contract(
                address,
                V3_POOL_ABI,
                provider
              );

              const liquidity = await pool.liquidity();

              if (liquidity > 0n) {
                pools.push({
                  dex: dex.name,
                  kind: "V3",
                  address,
                  router: dex.router,
                  quoter: dex.quoter,
                  tokenA: a,
                  tokenB: b,
                  fee,
                  liquidity: liquidity.toString()
                });
              }
            }
          } else if (dex.kind === "V2") {
            const address = await factory.getPair(
              a.address,
              b.address
            );

            if (address === ZERO) continue;

            const pair = new ethers.Contract(
              address,
              V2_PAIR_ABI,
              provider
            );

            const [reserves, token0, token1] =
              await Promise.all([
                pair.getReserves(),
                pair.token0(),
                pair.token1()
              ]);

            if (reserves[0] > 0n && reserves[1] > 0n) {
              pools.push({
                dex: dex.name,
                kind: "V2",
                address,
                router: dex.router,
                tokenA: a,
                tokenB: b,
                token0,
                token1,
                reserves: [
                  reserves[0].toString(),
                  reserves[1].toString()
                ]
              });
            }
          }
        } catch (error) {
          console.warn(
            `Pool lookup failed: ${dex.name} ${a.symbol}/${b.symbol}: ${error.message}`
          );
        }
      }
    }
  }

  return pools;
}

function buildRoutes(pools, tokens, tradeSizes) {
  const routes = [];

  for (const borrowed of tokens) {
    for (const intermediate of tokens) {
      if (borrowed.address.toLowerCase() ===
          intermediate.address.toLowerCase()) continue;

      const matching = pools.filter(pool => {
        const addresses = [
          pool.tokenA.address.toLowerCase(),
          pool.tokenB.address.toLowerCase()
        ];

        return addresses.includes(borrowed.address.toLowerCase()) &&
          addresses.includes(intermediate.address.toLowerCase());
      });

      for (const first of matching) {
        for (const second of matching) {
          if (first.address.toLowerCase() ===
              second.address.toLowerCase()) continue;

          const makeLeg = (pool, output) => ({
            kind: pool.kind,
            router: pool.router,
            tokenOut: output.address,
            ...(pool.kind === "V3"
              ? { quoter: pool.quoter, v3Fee: pool.fee }
              : {})
          });

          routes.push({
            label: `${borrowed.symbol}/${intermediate.symbol}: ${first.dex} -> ${second.dex}`,
            borrowedToken: borrowed,
            intermediateToken: intermediate,
            legOut: makeLeg(first, intermediate),
            legBack: makeLeg(second, borrowed),
            tradeSizes
          });
        }
      }
    }
  }

  return routes;
}

module.exports = {
  discoverPools,
  buildRoutes
};
