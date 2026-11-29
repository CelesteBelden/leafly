import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { allTerms, lookupTerm, parseGlossary } from "./glossary";

test("parses terms, multi-line definitions, avoid lists and sections", () => {
  const md = [
    "# Leafly",
    "",
    "## Investments",
    "",
    "**Holding**:",
    "The quantity of one Security",
    "held in one Account.",
    "_Avoid_: position, stake",
    "",
    "**Drift**:",
    "The gap between allocations.",
  ].join("\n");
  const g = parseGlossary(md);
  expect(g.get("holding")).toEqual({
    term: "Holding",
    definition: "The quantity of one Security held in one Account.",
    avoid: ["position", "stake"],
    section: "Investments",
  });
  expect(g.get("drift")?.definition).toBe("The gap between allocations.");
});

test("the real GLOSSARY.md parses into definitions for every term", () => {
  const terms = allTerms();
  expect(terms.length).toBeGreaterThan(40);
  for (const t of terms) expect(t.definition, t.term).not.toBe("");
});

test("lookup is case-insensitive and unknown terms throw", () => {
  expect(lookupTerm("current balance").term).toBe("Current balance");
  expect(lookupTerm("Investment Policy Statement (IPS)").section).toBe("Investments");
  expect(() => lookupTerm("Not A Term")).toThrow("isn't in GLOSSARY.md");
});

test("every <Term name> used in the app is in GLOSSARY.md", () => {
  const src = path.join(process.cwd(), "src");
  const used = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (/\.tsx$/.test(entry.name)) {
        for (const m of readFileSync(p, "utf8").matchAll(/<Term name="([^"]+)"/g)) used.add(m[1]);
      }
    }
  };
  walk(src);
  expect(used.size).toBeGreaterThan(0);
  for (const name of used) expect(() => lookupTerm(name), name).not.toThrow();
});
