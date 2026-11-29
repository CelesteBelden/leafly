import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { DpapiSecretStore } from "./dpapi";

describe.runIf(process.platform === "win32")("DpapiSecretStore", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "leafly-secrets-"));
  const store = new DpapiSecretStore(dir);
  afterAll(() => rm(dir, { recursive: true, force: true }));

  test("round-trips a secret, and the file on disk holds no plaintext", async () => {
    await store.set("plaid-access-token", "access-sandbox-abc123");
    expect(await store.get("plaid-access-token")).toBe("access-sandbox-abc123");
    const onDisk = await readFile(path.join(dir, "plaid-access-token.dpapi"), "utf8");
    expect(onDisk).not.toContain("abc123");
  });

  test("returns undefined for a missing secret, and after delete", async () => {
    expect(await store.get("missing")).toBeUndefined();
    await store.set("temp", "x");
    await store.delete("temp");
    expect(await store.get("temp")).toBeUndefined();
  });

  test("rejects names that could escape the folder", async () => {
    await expect(store.set("../evil", "x")).rejects.toThrow("Invalid secret name");
  });
});
