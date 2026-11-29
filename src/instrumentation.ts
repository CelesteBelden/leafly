export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Opening the database applies any pending migrations before the first request.
    const { getDb } = await import("./server/db");
    await getDb();
    console.log("[leafly] database ready");

    const { getPlaid, PlaidConfigError } = await import("./server/plaid/client");
    try {
      getPlaid();
    } catch (e) {
      if (!(e instanceof PlaidConfigError)) throw e;
      console.warn(`[leafly] hourly Sync is off: ${e.message}`);
      return;
    }
    const { getScheduler } = await import("./server/scheduler");
    const { getSecretStore } = await import("./server/secret-store");
    const { startHourlySync } = await import("./server/sync/schedule");
    const { getNotifier } = await import("./server/notifier");
    startHourlySync(getScheduler(), async () => ({ db: await getDb(), plaid: getPlaid(), secrets: getSecretStore(), notifier: getNotifier() }));
    console.log("[leafly] hourly Sync scheduled");
  }
}
