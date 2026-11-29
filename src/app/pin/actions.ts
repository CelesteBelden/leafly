"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/server/db";
import { isPinSet, PIN_PATTERN, replacePin, setInitialPin } from "@/server/pin";
import { PinActionError, pinGuarded, type PinFormState } from "@/server/pin/guard";

export async function setupPin(_prev: PinFormState, formData: FormData): Promise<PinFormState> {
  const pin = String(formData.get("newPin") ?? "");
  const confirm = String(formData.get("confirmPin") ?? "");
  if (!PIN_PATTERN.test(pin)) return { status: "error", message: "Your PIN must be exactly 6 digits." };
  if (pin !== confirm) return { status: "error", message: "The two PINs don't match." };

  const db = await getDb();
  if (await isPinSet(db)) return { status: "error", message: "A PIN is already set." };
  await setInitialPin(db, pin);
  redirect("/");
}

const changePinGuarded = pinGuarded(getDb, async (formData, db) => {
  const pin = String(formData.get("newPin") ?? "");
  if (!PIN_PATTERN.test(pin)) throw new PinActionError("Your new PIN must be exactly 6 digits.");
  if (pin !== formData.get("confirmPin")) throw new PinActionError("The two new PINs don't match.");
  await replacePin(db, pin);
  return "PIN changed.";
});

export async function changePin(prev: PinFormState, formData: FormData): Promise<PinFormState> {
  return changePinGuarded(prev, formData);
}
