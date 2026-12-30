const { expect } = require("chai");

describe("read-only scanner safety boundary", function () {
  it("does not expose a transaction-signing configuration", function () {
    process.env.ARBITRUM_RPC_URL = "https://arb1.arbitrum.io/rpc";
    delete require.cache[require.resolve("../bot/config")];
    const config = require("../bot/config");
    expect(config.executionEnabled).to.equal(false);
    expect(config.dryRun).to.equal(true);
    expect(config.privateKey).to.equal(undefined);
    expect(config.contractAddress).to.equal(undefined);
  });

  it("refuses every request to execute a transaction", async function () {
    const { maybeExecute } = require("../bot/executor");
    let error;
    try { await maybeExecute(); } catch (caught) { error = caught; }
    expect(error).to.be.instanceOf(Error);
    expect(error.message).to.match(/disabled/i);
  });

  it("accepts the legacy RPC variable only as a read-only alias", function () {
    delete process.env.ARBITRUM_RPC_URL;
    process.env.RPC_URL = "https://arb1.arbitrum.io/rpc";
    delete require.cache[require.resolve("../bot/config")];
    const config = require("../bot/config");
    expect(config.rpcUrl).to.equal(process.env.RPC_URL);
    expect(config.executionEnabled).to.equal(false);
  });
});
