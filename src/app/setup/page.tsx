import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PinSetup } from "@/components/pin/pin-setup";
import { getDb } from "@/server/db";
import { isPinSet } from "@/server/pin";

export default function SetupPage() {
  return (
    <Suspense fallback={null}>
      <SetupUnlessPinSet />
    </Suspense>
  );
}

async function SetupUnlessPinSet() {
  await connection();
  if (await isPinSet(await getDb())) redirect("/");
  return <PinSetup />;
}
