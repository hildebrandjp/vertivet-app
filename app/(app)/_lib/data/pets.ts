import "server-only";
import { cache } from "react";
import { portalApiRequest } from "@/app/shared/server/portal-session";
import { addDemoPet, getDemoPets } from "./demo-pets";
import {
  type OwnerSession,
  readOwnerData,
  requireOwnerSession,
  verifySession,
} from "./owner-session";
import type { NewPet, Pet } from "./types";

async function loadPets(session: OwnerSession): Promise<Pet[]> {
  return session.demo ? getDemoPets() : readOwnerData<Pet[]>("/pets", session);
}

export const getPets = cache(async () => loadPets(await verifySession()));

export async function fetchPetsForAction(): Promise<Pet[]> {
  return loadPets(await requireOwnerSession());
}

export async function createPet(
  input: NewPet,
): Promise<"saved" | "limited" | "failed"> {
  const session = await requireOwnerSession();
  if (session.demo) return (await addDemoPet(input)) ? "saved" : "limited";

  const result = await portalApiRequest("owner", "/pets", {
    method: "POST",
    body: input,
    token: session.token,
  });
  if (result.ok) return "saved";
  return "failed";
}
