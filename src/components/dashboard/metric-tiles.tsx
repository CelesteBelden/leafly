"use client";

import { startTransition, useEffect, useId, useLayoutEffect, useRef, useState, ViewTransition, type ReactNode } from "react";

export type Metric = {
  key: string;
  /** Plain text, for accessible names. */
  name: string;
  /** What the tile shows as its label: may hold a glossary <Term>. */
  label: ReactNode;
  value: string;
  note?: ReactNode;
  /** The detail view: stats and charts, rendered on the server. */
  detail: ReactNode;
};

/**
 * The Dashboard's stat tiles. Clicking one grows it into a detail view: React's
 * <ViewTransition> pairs the tile with the open panel by name, so the browser morphs one into
 * the other (styles in globals.css). Escape, the close button or a click outside shrinks it
 * back and returns focus to the tile. Browsers without view transitions just open and close.
 */
export function MetricTiles({ metrics }: { metrics: Metric[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const last = useRef<string | null>(null);
  const show = (key: string | null) => startTransition(() => setOpen(key));
  useEffect(() => {
    if (open) last.current = open;
    else if (last.current) {
      buttons.current.get(last.current)?.focus();
      last.current = null;
    }
  }, [open]);
  const current = metrics.find((m) => m.key === open);

  return (
    <>
      <section aria-label="Totals" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {metrics.map((m) =>
          m.key === open ? (
            // Holds the tile's place in the grid while it's open; unnamed, so it doesn't morph.
            <div key={m.key} className="invisible" aria-hidden>
              <TileFace metric={m} />
            </div>
          ) : (
            <ViewTransition key={m.key} name={`metric-${m.key}`} share="metric-morph" default="none">
              <div className="group relative flex flex-col gap-1 rounded-lg border border-zinc-200 bg-background p-4 transition-colors hover:border-emerald-500 dark:border-zinc-800 dark:hover:border-emerald-600">
                <TileFace
                  metric={m}
                  button={(face) => (
                    <button
                      ref={(el) => {
                        if (el) buttons.current.set(m.key, el);
                        else buttons.current.delete(m.key);
                      }}
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={`${m.name}: ${m.value}. Show details`}
                      onClick={() => show(m.key)}
                      className="self-start text-left outline-none after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-emerald-600"
                    >
                      {face}
                    </button>
                  )}
                />
              </div>
            </ViewTransition>
          ),
        )}
      </section>
      {current && <MetricDialog metric={current} onClose={() => show(null)} />}
    </>
  );
}

const valueClass = "text-2xl font-semibold tabular-nums";

/** A tile's contents. The label sits above the click target so its Term keeps its hover. */
function TileFace({ metric: m, button }: { metric: Metric; button?: (face: ReactNode) => ReactNode }) {
  const value = button ? (
    <ViewTransition name={`metric-value-${m.key}`} share="metric-morph" default="none">
      <span className={`block ${valueClass}`}>{m.value}</span>
    </ViewTransition>
  ) : (
    <span className={`block ${valueClass}`}>{m.value}</span>
  );
  return (
    <>
      <span className="pointer-events-none relative z-10 self-start text-sm text-zinc-600 dark:text-zinc-400 [&_[aria-describedby]]:pointer-events-auto [&_[role=tooltip]]:pointer-events-auto">
        {m.label}
      </span>
      {button ? button(value) : value}
      {m.note && <span className="text-xs text-zinc-500">{m.note}</span>}
      <ExpandIcon className="absolute top-4 right-4 size-4 text-zinc-400 transition-colors group-hover:text-emerald-600 dark:text-zinc-500" />
    </>
  );
}

function MetricDialog({ metric: m, onClose }: { metric: Metric; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  // Opened during the commit, so the view transition's "after" snapshot already has it.
  // Focus goes to Close, not the first focusable (which may be a Term, popping its definition).
  useLayoutEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    closeRef.current?.focus();
    // Next keeps a page it navigates away from mounted but hidden, running this cleanup: an
    // open modal there would leave the next page inert and unscrollable.
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-0 h-dvh open:flex max-h-none w-screen max-w-none flex-col items-center overflow-y-auto border-0 bg-transparent p-4 text-foreground backdrop:bg-black/50 sm:p-8"
    >
      <div className="relative my-auto w-full max-w-page">
        {/* Only the card's surface morphs from the tile; the detail is a sibling so it can rise in on its own. */}
        <ViewTransition name={`metric-${m.key}`} share="metric-morph" default="none">
          <div className="absolute inset-0 rounded-xl border border-zinc-200 bg-background shadow-2xl dark:border-zinc-800" />
        </ViewTransition>
        <div className="relative flex flex-col gap-6 p-6">
          <header className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h2 id={titleId} className="text-sm text-zinc-600 dark:text-zinc-400">
                {m.label}
              </h2>
              <ViewTransition name={`metric-value-${m.key}`} share="metric-morph" default="none">
                <span className="block text-4xl font-semibold tabular-nums">{m.value}</span>
              </ViewTransition>
              {m.note && <span className="text-sm text-zinc-500">{m.note}</span>}
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label={`Close ${m.name} details`}
              className="rounded-md p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" aria-hidden>
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </header>
          {/* Rises in once the card has mostly grown (keyframes in globals.css). */}
          <div className="animate-[metric-rise_280ms_cubic-bezier(0.2,0,0,1)_200ms_both] motion-reduce:animate-none">{m.detail}</div>
        </div>
      </div>
    </dialog>
  );
}

function ExpandIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" />
    </svg>
  );
}
