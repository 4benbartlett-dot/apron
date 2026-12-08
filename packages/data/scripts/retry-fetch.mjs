// fetch, tried again when the network or the server lets go.
//
// On Dec 8, 2026 one connect timeout to Basketball-Reference stopped a
// refresh at its second step. A dropped connection, a 429 or a 5xx is a
// reason to wait and ask again, not to stop. Anything else (a 404, a 403) is
// an answer, and is returned to the caller to decide.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchRetry(url, init = {}, tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, init);
      if (res.status !== 429 && res.status < 500) return res;
      last = new Error(`HTTP ${res.status} for ${url}`);
    } catch (e) {
      last = e;
    }
    if (i < tries - 1) {
      const wait = 4000 * (i + 1);
      console.error(`  ${last?.cause?.code ?? last?.message ?? last}; trying ${url} again in ${wait / 1000}s (${i + 2} of ${tries})`);
      await sleep(wait);
    }
  }
  throw last;
}
