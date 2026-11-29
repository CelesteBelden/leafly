import { expect, test } from "vitest";
import { plaidEnv, PlaidConfigError } from "./client";

test.each([undefined, "", "  "])("unset (%j) means sandbox", (raw) => {
  expect(plaidEnv(raw)).toBe("sandbox");
});

test.each(["production", "Production", " production ", '"production"', "'PRODUCTION'"])(
  "%j means production",
  (raw) => expect(plaidEnv(raw)).toBe("production"),
);

test.each(["sandbox", "Sandbox", '"sandbox"'])("%j means sandbox", (raw) => {
  expect(plaidEnv(raw)).toBe("sandbox");
});

test.each(["prod", "development", "live", "productoin"])("%j is an error, never a silent fallback", (raw) => {
  expect(() => plaidEnv(raw)).toThrow(PlaidConfigError);
});
