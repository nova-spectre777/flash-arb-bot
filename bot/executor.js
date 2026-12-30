
const { ethers } = require("ethers");
const { FLASH_ARB_EXECUTOR_ABI } = require("./abis");

const BPS = 10000n;
const DEX_KIND = { V2: 0, V3: 1 };

const ALLOWED_ROUTERS = new Set([
  "0xc873fecbd354f5a56e00e710b90ef4201db2448d",
  "0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45"
]);

function withSlippage(amount, bps) {
  return amount * (BPS - BigInt(bps)) / BPS;
}

function buildLeg(leg, quotedOut, slippageBps) {
  const router = leg.router.toLowerCase();

  if (!ALLOWED_ROUTERS.has(router)) {
    throw new Error(`Router not allowlisted: ${leg.router}`);
  }

  if (!(leg.kind in DEX_KIND)) {
    throw new Error(`Unsupported DEX kind: ${leg.kind}`);
  }

  if (leg.kind === "V3" && !leg.v3Fee) {
    throw new Error("Missing V3 fee tier");
  }

  return {
    kind: DEX_KIND[leg.kind],
    router: leg.router,
    tokenOut: leg.tokenOut,
    v3Fee: leg.v3Fee || 0,
    minAmountOut: withSlippage(quotedOut, slippageBps)
  };
}

async function maybeExecute({ opportunity, provider, config }) {
  if (config.dryRun) {
    throw new Error("Live execution requested but DRY_RUN is true.");
  }

  if (!config.privateKey || !config.contractAddress) {
    throw new Error("Missing PRIVATE_KEY or CONTRACT_ADDRESS.");
  }

  const { pair, amountIn, intermediateOut, finalOut, grossProfit } =
    opportunity;

  if (grossProfit <= 0n || !opportunity.isOpportunity) {
    return { submitted: false, reason: "Not profitable" };
  }

  if (
    pair.legOut.tokenOut.toLowerCase() !==
    pair.intermediateToken.address.toLowerCase()
  ) {
    throw new Error("First leg output token mismatch.");
  }

  if (
    pair.legBack.tokenOut.toLowerCase() !==
    pair.borrowedToken.address.toLowerCase()
  ) {
    throw new Error("Second leg output token mismatch.");
  }

  const wallet = new ethers.Wallet(config.privateKey, provider);
  const network = await provider.getNetwork();

  if (network.chainId !== 42161n) {
    throw new Error("Wrong network. Arbitrum One required.");
  }

  const contract = new ethers.Contract(
    config.contractAddress,
    FLASH_ARB_EXECUTOR_ABI,
    wallet
  );

  const owner = await contract.owner();

  if (owner.toLowerCase() !== wallet.address.toLowerCase()) {
    throw new Error("Wallet is not the deployed contract owner.");
  }

  const params = {
    leg1: buildLeg(pair.legOut, intermediateOut, config.slippageBps),
    leg2: buildLeg(pair.legBack, finalOut, config.slippageBps),
    minProfit:
      grossProfit * BigInt(config.minProfitBufferBps) / BPS,
    deadline: Math.floor(Date.now() / 1000) + 60
  };

  if (params.minProfit <= 0n) {
    throw new Error("Minimum profit must be positive.");
  }

  const args = [
    pair.borrowedToken.address,
    amountIn,
    params
  ];

  // Check whether the transaction would succeed at the current state.
  // This is an RPC preflight, not a submitted transaction.
  await contract.startArbitrage.staticCall(...args);

  const gasEstimate = await contract.startArbitrage.estimateGas(...args);
  const gasLimit = gasEstimate * 120n / 100n;

  const feeData = await provider.getFeeData();
  const overrides = { gasLimit };

  if (feeData.maxFeePerGas) {
    overrides.maxFeePerGas = feeData.maxFeePerGas;
    overrides.maxPriorityFeePerGas =
      feeData.maxPriorityFeePerGas ?? 0n;
  } else if (feeData.gasPrice) {
    overrides.gasPrice = feeData.gasPrice;
  } else {
    throw new Error("Could not obtain transaction gas price.");
  }

  const balance = await provider.getBalance(wallet.address);
  const maxGasPrice =
    overrides.maxFeePerGas ?? overrides.gasPrice;

  if (balance < gasLimit * maxGasPrice) {
    throw new Error("Insufficient ETH for transaction gas.");
  }

  console.log("Submitting real Arbitrum transaction...");

  const tx = await contract.startArbitrage(
    ...args,
    overrides
  );

  console.log("Transaction submitted:", tx.hash);

  const receipt = await tx.wait();

  if (receipt.status !== 1) {
    throw new Error(`Transaction reverted: ${tx.hash}`);
  }

  console.log("Transaction confirmed:", receipt.hash);
  console.log("Block:", receipt.blockNumber);

  return {
    submitted: true,
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber
  };
}

module.exports = { maybeExecute };
