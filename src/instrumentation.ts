export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Opening the database applies any pending migrations before the first request.
    const { getDb } = await import("./server/db");
    await getDb();
    console.log("[leafly] database ready");
  }
}
