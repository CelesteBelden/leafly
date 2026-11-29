"use client";

import { memo, useEffect, useId, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ColumnChart, type Column } from "@/components/charts/column-chart";

/**
 * One of Claude's replies, drawn by the app: Markdown with raw HTML dropped, ```mermaid
 * blocks as diagrams and ```chart blocks as column charts. Diagrams and charts are drawn once
 * the reply is complete, since a half-written block can't be parsed.
 */
export const Reply = memo(function Reply({ text, done }: { text: string; done: boolean }) {
  return (
    <div className="ai-reply">
      <Markdown remarkPlugins={[remarkGfm]} skipHtml components={done ? DONE : STREAMING}>
        {text}
      </Markdown>
    </div>
  );
});

const block = (done: boolean): Components["pre"] =>
  function Pre({ node, children }) {
    const code = node?.children[0];
    if (code?.type !== "element") return <pre>{children}</pre>;
    const lang = String((code.properties.className as string[] | undefined)?.[0] ?? "");
    const source = code.children.map((c) => (c.type === "text" ? c.value : "")).join("");
    if (lang === "language-mermaid") return done ? <Diagram source={source} /> : <Drawing what="diagram" />;
    if (lang === "language-chart") return done ? <Chart source={source} /> : <Drawing what="chart" />;
    return <pre>{children}</pre>;
  };

// Module-level, so finished replies keep their drawn diagrams while the next one streams.
const STREAMING: Components = { pre: block(false) };
const DONE: Components = { pre: block(true) };

const Drawing = ({ what }: { what: string }) => <p className="text-sm text-zinc-500">Drawing {what}…</p>;

function Diagram({ source }: { source: string }) {
  const id = `mermaid-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    import("mermaid")
      .then(async ({ default: mermaid }) => {
        const dark = matchMedia("(prefers-color-scheme: dark)").matches;
        // "strict" sanitizes labels and turns off scripts and click handlers in diagrams.
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true, theme: dark ? "dark" : "default" });
        const r = await mermaid.render(id, source);
        if (live) setSvg(r.svg);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [id, source]);
  if (failed) return <pre>{source}</pre>;
  if (!svg) return <Drawing what="diagram" />;
  // Mermaid's own SVG output, sanitized by its strict security level.
  return <div className="my-3 overflow-x-auto [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: svg }} />;
}

type ChartSpec = { title?: string; series: string; columns: Column[] };

/** Validates a ```chart block's JSON, which Claude wrote; null if it doesn't fit. */
export function parseChart(source: string): ChartSpec | null {
  let v;
  try {
    v = JSON.parse(source);
  } catch {
    return null;
  }
  const list: unknown = v?.columns;
  if (!Array.isArray(list) || list.length === 0 || list.length > 60) return null;
  const columns: Column[] = [];
  for (const [i, c] of list.entries()) {
    if (typeof c?.label !== "string" || typeof c?.value !== "number" || !Number.isFinite(c.value)) return null;
    columns.push({ key: String(i), short: c.label, long: c.label, value: c.value });
  }
  return { title: typeof v.title === "string" ? v.title : undefined, series: typeof v.series === "string" ? v.series : "Value", columns };
}

function Chart({ source }: { source: string }) {
  const spec = parseChart(source);
  if (!spec) return <pre>{source}</pre>;
  return (
    <figure className="my-3">
      {spec.title && <figcaption className="mb-1 text-sm font-semibold">{spec.title}</figcaption>}
      <ColumnChart columns={spec.columns} series={spec.series} diverging={spec.columns.some((c) => c.value < 0)} />
    </figure>
  );
}
