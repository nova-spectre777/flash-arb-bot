// Deliberately disabled: this build is a read-only market monitor.
async function maybeExecute() {
  throw new Error("Transaction execution is disabled in this build. The scanner is read-only.");
}
module.exports = { maybeExecute };
