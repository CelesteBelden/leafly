import { eq } from "drizzle-orm";
import { afterEach, expect, test } from "vitest";
import { openDb } from "./index";
import { appSettings } from "./schema";

let close: (() => Promise<void>) | undefined;
afterEach(async () => close?.());

test("migrations apply and settings round-trip", async () => {
  const opened = await openDb();
  close = opened.close;
  await opened.db.insert(appSettings).values({ key: "example", value: { n: 1 } });
  const [row] = await opened.db.select().from(appSettings).where(eq(appSettings.key, "example"));
  expect(row.value).toEqual({ n: 1 });
});
