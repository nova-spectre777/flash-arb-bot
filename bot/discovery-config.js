
const TOKENS = {
  WETH: {
    symbol: "WETH",
    address: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1",
    decimals: 18,
    isWeth: true,
    isStable: false
  },
  USDC: {
    symbol: "USDC",
    address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    decimals: 6,
    isWeth: false,
    isStable: true
  },
  USDT: {
    symbol: "USDT",
    address: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
    decimals: 6,
    isWeth: false,
    isStable: true
  },
  ARB: {
    symbol: "ARB",
    address: "0x912CE59144191C1204E64559FE8253a0e49E6548",
    decimals: 18,
    isWeth: false,
    isStable: false
  }
};

const DEXES = [
  {
    name: "Camelot V2",
    kind: "V2",
    factory: "0x6EcCab422D763aC031210895C81787E87B43A652",
    router: "0xc873fEcbd354f5A56E00E710B90EF4201db2448d"
  },
  {
    name: "Uniswap V3",
    kind: "V3",
    factory: "0x1F98431c8aD98523631AE4a59f267346ea31F984",
    router: "0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45",
    quoter: "0x61fFE014bA17989E743c5F6cB21bF9697530B21e",
    fees: [100, 500, 3000, 10000]
  }
];

const TRADE_SIZES = ["0.001", "0.005", "0.01"];

module.exports = {
  TOKENS,
  DEXES,
  TRADE_SIZES
};
