import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Reply } from "@/components/ai/reply";
import { KnowledgeCheck } from "@/components/learn/knowledge-check";
import { WriteLesson } from "@/components/learn/write-lesson";
import { getDb } from "@/server/db";
import { lookupSlug } from "@/server/glossary";
import { latestLesson } from "@/server/lessons";
import { plaidEnv } from "@/server/plaid/client";

export default function LessonPage({ params }: PageProps<"/learn/[slug]">) {
  return (
    <Suspense fallback={<p className="text-zinc-500">Loading the Lesson…</p>}>
      <LessonView params={params} />
    </Suspense>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** A Lesson, always in the same order: TL;DR, analogy, diagram, the owner's numbers, Knowledge check. */
async function LessonView({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const entry = lookupSlug(slug);
  if (!entry) notFound();
  await connection();
  const stored = await latestLesson(await getDb(), plaidEnv(), entry.term);
  return (
    <article className="flex max-w-2xl flex-col gap-8">
      <header className="flex flex-col gap-2">
        <p className="text-sm text-zinc-500">Lesson · {entry.section}</p>
        <h1 className="text-3xl font-semibold">{entry.term}</h1>
        <p className="text-zinc-600 dark:text-zinc-400">{entry.definition}</p>
      </header>
      {!stored ? (
        <WriteLesson slug={slug} auto label="Write this Lesson" />
      ) : (
        <>
          <Part title="TL;DR">
            <Reply text={stored.lesson.tldr} done />
          </Part>
          <Part title="Explain like I'm 5">
            <Reply text={stored.lesson.analogy} done />
          </Part>
          <Part title="Diagram">
            <Reply text={"```mermaid\n" + stored.lesson.diagram + "\n```"} done />
          </Part>
          <Part title="Your numbers">
            <Reply text={stored.lesson.yourNumbers} done />
          </Part>
          <Part title="Knowledge check">
            <KnowledgeCheck lessonId={stored.id} topic={entry.section} questions={stored.lesson.knowledgeCheck} />
          </Part>
          <footer className="flex flex-col gap-2 border-t border-zinc-200 pt-4 text-sm text-zinc-500 dark:border-zinc-800">
            <p>Written by Claude on {stored.createdAt.toLocaleDateString("en-US", { dateStyle: "long" })}, with your numbers from that day.</p>
            <WriteLesson slug={slug} label="Write it again with my latest numbers" />
          </footer>
        </>
      )}
    </article>
  );
}
