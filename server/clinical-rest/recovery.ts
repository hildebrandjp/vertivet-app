import { randomBytes } from "node:crypto";
import type { Knex } from "knex";
import {
  hashPassword,
  hashToken,
} from "@/server/practice/application/practice";

const RESET_LIFETIME_MS = 30 * 60_000;

export async function allowAuthAttempt(
  db: Knex,
  action: "login" | "register" | "reset",
  identity: string,
) {
  const now = Date.now();
  const key = `${action}:${hashToken(identity)}`;
  return db.transaction(async (trx) => {
    await trx("portal_rate_limits").where("expires_at", "<=", now).delete();
    const budgets = [
      {
        name: `global:${action}`,
        limit: action === "login" ? 120 : 30,
        window: 60_000,
      },
      { name: key, limit: action === "login" ? 10 : 3, window: 15 * 60_000 },
    ];
    for (const { name, limit } of budgets) {
      const existing = await trx("portal_rate_limits").where({ name }).first();
      if (existing && existing.attempts >= limit) return false;
    }
    for (const { name, window } of budgets) {
      await trx("portal_rate_limits")
        .insert({ name, attempts: 1, expires_at: now + window })
        .onConflict("name")
        .merge({ attempts: trx.raw("attempts + 1") });
    }
    return true;
  });
}

export async function issuePasswordResets(db: Knex, email: string) {
  return db.transaction(async (trx) => {
    const now = new Date();
    await trx("portal_password_resets")
      .where("expires_at", "<=", now.toISOString())
      .delete();
    const accounts = await Promise.all([
      trx("owner_accounts").where({ email }).select("id").first(),
      trx("users").where({ email }).select("id").first(),
    ]);
    const resets: { portal: "owner" | "clinic"; token: string }[] = [];
    for (const [index, account] of accounts.entries()) {
      if (!account) continue;
      const portal = index === 0 ? "owner" : "clinic";
      const token = randomBytes(32).toString("hex");
      await trx("portal_password_resets")
        .insert({
          token_hash: hashToken(token),
          account_id: account.id,
          portal,
          expires_at: new Date(+now + RESET_LIFETIME_MS).toISOString(),
        })
        .onConflict(["portal", "account_id"])
        .merge(["token_hash", "expires_at"]);
      resets.push({ portal, token });
    }
    return resets;
  });
}

export async function completePasswordReset(
  db: Knex,
  token: string,
  password: string,
) {
  if (
    !/^[a-f0-9]{64}$/.test(token) ||
    password.length < 12 ||
    password.length > 128
  )
    return false;
  const key = hashToken(token);
  const exists = await db("portal_password_resets")
    .where({ token_hash: key })
    .where("expires_at", ">", new Date().toISOString())
    .first();
  if (!exists) return false;
  const passwordHash = await hashPassword(password);
  return db.transaction(async (trx) => {
    const validToken = trx("portal_password_resets")
      .where({ token_hash: key })
      .where("expires_at", ">", new Date().toISOString());
    const reset = await validToken.clone().first();
    if (!reset || (await validToken.delete()) !== 1) return false;
    const owner = reset.portal === "owner";
    const changed = await trx(owner ? "owner_accounts" : "users")
      .where({ id: reset.account_id })
      .update({ password_hash: passwordHash });
    if (!changed) return false;
    await trx(owner ? "owner_sessions" : "sessions")
      .where(owner ? "owner_id" : "user_id", reset.account_id)
      .delete();
    return true;
  });
}

export function passwordResetMailer() {
  const apiKey = process.env.VERTIVET_MAIL_API_KEY;
  const from = process.env.VERTIVET_MAIL_FROM;
  const origin = process.env.VERTIVET_ORIGIN;
  if (!apiKey || !from || !origin) return null;
  const url = new URL(origin);
  if (
    url.protocol !== "https:" &&
    !["localhost", "127.0.0.1"].includes(url.hostname)
  )
    throw new Error("Configure an HTTPS password recovery origin.");
  return async (
    email: string,
    resets: Awaited<ReturnType<typeof issuePasswordResets>>,
  ) => {
    if (!resets.length) return;
    const text = resets
      .map(({ portal, token }) => {
        const link = new URL("/reset-password", url);
        link.searchParams.set("token", token);
        return `${portal === "owner" ? "Pet owner" : "Clinic"} password reset: ${link.href}`;
      })
      .join("\n");
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: "Reset your VertiVet password",
        text: `These links expire in 30 minutes.\n\n${text}`,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error("Password reset email delivery failed.");
  };
}
