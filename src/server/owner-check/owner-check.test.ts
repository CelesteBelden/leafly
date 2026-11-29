import { expect, test } from "vitest";
import { isOwnerRequest } from "./index";

test.each(["localhost:3000", "127.0.0.1:3000", "LOCALHOST", "[::1]:3000"])("allows %s", (host) => {
  expect(isOwnerRequest(host)).toBe(true);
});

test.each(["evil.example.com", "localhost.evil.com", "192.168.1.20:3000", null])("blocks %s", (host) => {
  expect(isOwnerRequest(host)).toBe(false);
});
