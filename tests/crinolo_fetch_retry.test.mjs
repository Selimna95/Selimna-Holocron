import assert from "node:assert/strict";
import { fetchResponse } from "../scripts/build-crinolo-gamedata.mjs";

const waits = [];
let attempts = 0;
const response = await fetchResponse("relicTierDefinition.json", {
  maxAttempts: 4,
  baseDelayMs: 10,
  sleep: async ms => waits.push(ms),
  fetchImpl: async url => {
    attempts++;
    assert.match(url, /relicTierDefinition\\.json$/);
    if (attempts < 3) return { ok: false, status: 503 };
    return { ok: true, status: 200 };
  }
});
assert.equal(response.status, 200);
assert.equal(attempts, 3);
assert.deepEqual(waits, [10, 20]);

let permanentAttempts = 0;
await assert.rejects(
  () => fetchResponse("missing.json", {
    sleep: async () => assert.fail("Permanent HTTP errors must not be retried"),
    fetchImpl: async () => {
      permanentAttempts++;
      return { ok: false, status: 404 };
    }
  }),
  /HTTP 404/
);
assert.equal(permanentAttempts, 1);

let networkAttempts = 0;
const networkWaits = [];
await fetchResponse("statProgression.json", {
  maxAttempts: 3,
  baseDelayMs: 5,
  sleep: async ms => networkWaits.push(ms),
  fetchImpl: async () => {
    networkAttempts++;
    if (networkAttempts === 1) throw new Error("temporary network reset");
    return { ok: true, status: 200 };
  }
});
assert.equal(networkAttempts, 2);
assert.deepEqual(networkWaits, [5]);

console.log("Crinolo transient fetch retry tests: OK");