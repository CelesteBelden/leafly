import { readFileSync } from "node:fs";
import path from "node:path";

export type GlossaryEntry = { term: string; definition: string; avoid: string[]; section: string };

/**
 * Parses GLOSSARY.md, the single source of truth for the app's financial terms:
 *
 *   **Term**:
 *   Definition, possibly over several lines.
 *   _Avoid_: other, words
 */
export function parseGlossary(markdown: string): Map<string, GlossaryEntry> {
  const entries = new Map<string, GlossaryEntry>();
  let section = "";
  let current: GlossaryEntry | null = null;
  const finish = () => {
    if (current) entries.set(current.term.toLowerCase(), { ...current, definition: current.definition.trim() });
    current = null;
  };
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = line.match(/^##\s+(.+)$/);
    const term = line.match(/^\*\*(.+?)\*\*:\s*$/);
    const avoid = line.match(/^_Avoid_:\s*(.+)$/);
    if (heading) {
      finish();
      section = heading[1];
    } else if (term) {
      finish();
      current = { term: term[1], definition: "", avoid: [], section };
    } else if (current && avoid) {
      current.avoid = avoid[1].split(",").map((s) => s.trim()).filter(Boolean);
    } else if (current && line === "") {
      if (current.definition) finish();
    } else if (current) {
      current.definition += (current.definition ? " " : "") + line;
    }
  }
  finish();
  return entries;
}

// Read once per server process. GLOSSARY.md doesn't change at runtime, so this is safe to
// keep in the static shell.
const glossary = parseGlossary(readFileSync(path.join(process.cwd(), "GLOSSARY.md"), "utf8"));

/** The entry for a term, matched case-insensitively. Throws for unknown terms, so typos fail loudly. */
export function lookupTerm(name: string): GlossaryEntry {
  const entry = glossary.get(name.toLowerCase());
  if (!entry) throw new Error(`"${name}" isn't in GLOSSARY.md. Add it there first (see CLAUDE.md).`);
  return entry;
}

export function allTerms(): GlossaryEntry[] {
  return [...glossary.values()];
}

/** A term's path segment, as in /learn/cash-flow. */
export const termSlug = (term: string) => term.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** The entry whose slug this is, or undefined. */
export function lookupSlug(slug: string): GlossaryEntry | undefined {
  return allTerms().find((e) => termSlug(e.term) === slug);
}
