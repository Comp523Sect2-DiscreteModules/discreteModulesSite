// The database can be briefly (or not so briefly) unavailable when the app
// starts: on OpenShift it may be idled, restarting or moving to another node.
// Exiting would put the pod in CrashLoopBackOff, whose growing delays keep the
// site down after the database is back, so we wait for it instead.

// Postgres error codes that waiting can't fix: bad login (class 28), database
// doesn't exist (3D000), missing table or column and other schema or permission
// problems (class 42).
export function isSetupError(err) {
  return /^(28|42|3D)/.test(err.code ?? '');
}

// Runs `check` until it succeeds, doubling the pause between tries up to
// maxDelayMs. Setup errors are thrown straight away.
export async function waitForDb(
  check,
  {
    initialDelayMs = 1000,
    maxDelayMs = 15000,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {},
) {
  let delay = initialDelayMs;
  for (;;) {
    try {
      await check();
      return;
    } catch (err) {
      if (isSetupError(err)) throw err;
      console.warn(
        `Database not reachable (${err.message || err.code}). ` +
          `Trying again in ${delay / 1000}s.`,
      );
      await sleep(delay);
      delay = Math.min(delay * 2, maxDelayMs);
    }
  }
}
