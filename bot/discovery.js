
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
  "function getReserves() view returns (uint112,uint112,uint32)"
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

        for (const fee of dex.kind === "V3" ? dex.fees : [0]) {
          try {
            const address = dex.kind === "V3"
              ? await factory.getPool(a.address, b.address, fee)
              : await factory.getPair(a.address, b.address);

            if (!address || address === ZERO) continue;

            const pool = new ethers.Contract(
              address,
              dex.kind === "V3" ? V3_POOL_ABI : V2_PAIR_ABI,
              provider
            );

            if (dex.kind === "V3") {
              const liquidity = await pool.liquidity();
              if (liquidity === 0n) continue;

              pools.push({
                address, dex: dex.name, kind: "V3",
                router: dex.router, quoter: dex.quoter,
                tokenA: a, tokenB: b, fee
              });
            } else {
              const reserves = await pool.getReserves();
              if (reserves[0] === 0n || reserves[1] === 0n) continue;

              pools.push({
                address, dex: dex.name, kind: "V2",
                router: dex.router,
                tokenA: a, tokenB: b
              });
            }
          } catch (error) {
            console.warn(`${dex.name} ${a.symbol}/${b.symbol}: ${error.message}`);
          }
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
      if (borrowed.address.toLowerCase() === intermediate.address.toLowerCase()) {
        continue;
      }

      const matches = pools.filter(pool => {
        const addresses = [
          pool.tokenA.address.toLowerCase(),
          pool.tokenB.address.toLowerCase()
        ];

        return addresses.includes(borrowed.address.toLowerCase()) &&
          addresses.includes(intermediate.address.toLowerCase());
      });

      for (const first of matches) {
        for (const second of matches) {
          if (first.address.toLowerCase() === second.address.toLowerCase()) continue;

          const makeLeg = (pool, output) => ({
            kind: pool.kind,
            router: pool.router,
            tokenOut: output.address,
            v3Fee: pool.kind === "V3" ? pool.fee : 0,
            quoter: pool.quoter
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

module.exports = { discoverPools, buildRoutes };
