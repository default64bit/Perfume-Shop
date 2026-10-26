import dotenv from "dotenv";
import pg from "pg";
import { expect, type Page } from "@playwright/test";
import { createWalletFactory } from "../../fixtures/wallet-factory";
import { gotoHydrated } from "./page";

dotenv.config({ quiet: true });

/** Removes a test account and everything the sign-in flow left for it (sessions, challenges, sends). */
export async function removeTestAccount(phone: string) {
  if (!process.env.DATABASE_URL) return;
  await removeWalletData(phone);
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("DELETE FROM favorites WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [phone]);
    await client.query("DELETE FROM addresses WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [phone]);
    await client.query("DELETE FROM auth_sessions WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [phone]);
    await client.query("DELETE FROM otp_send_events WHERE phone_e164 = $1 OR user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [phone]);
    await client.query("DELETE FROM otp_challenges WHERE phone_e164 = $1 OR user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [phone]);
    try {
      await client.query("DELETE FROM users WHERE phone_e164 = $1", [phone]);
    } catch (error) {
      // An account that another spec used as an admin is referenced by append-only audit events; it stays, with its sign-in data gone.
      if (!["23001", "23503"].includes((error as { code?: string }).code ?? "")) throw error;
    }
  } finally {
    await client.end();
  }
}

/**
 * Signs the page's browser context in through the real endpoints (needs the mock SMS adapter in test
 * mode, which returns the code), so a test does not depend on the sign-in form's hydration timing.
 * The form itself is covered by `sign-in.spec.ts`.
 */
export async function signInThroughApi(page: Page, phone: string) {
  const origin = new URL(page.url() === "about:blank" ? (process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000") : page.url()).origin;
  const headers = { origin, "content-type": "application/json" };
  const requested = await page.request.post(`${origin}/api/v1/auth/otp/request`, { headers, data: { phone, locale: "en" } });
  expect(requested.status()).toBe(200);
  const { testCode } = (await requested.json()) as { testCode?: string };
  expect(testCode, "the dev server must run with NUXT_SMS_PROVIDER=mock").toMatch(/^\d{5}$/);
  const verified = await page.request.post(`${origin}/api/v1/auth/otp/verify`, { headers, data: { phone, code: testCode } });
  expect(verified.status()).toBe(200);
}

/** Opens a private page as the signed-in test account. */
export async function openSignedIn(page: Page, phone: string, path: string) {
  const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000";
  await signInThroughApi(await ensureOrigin(page, base), phone);
  await gotoHydrated(page, path);
}

async function ensureOrigin(page: Page, base: string) {
  if (page.url() === "about:blank") await page.goto(`${base}/api/health/live`);
  return page;
}

/** Inserts a second, already registered account (for the "number belongs to another account" case). */
export async function insertTestUser(phone: string) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required to seed a second account");
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("INSERT INTO users (phone_e164, phone_verified_at) VALUES ($1, now()) ON CONFLICT DO NOTHING", [phone]);
  } finally {
    await client.end();
  }
}

/** The sign-in phone the database holds for a user, found by the phone it had or has. */
export async function phoneInDatabase(candidates: string[]): Promise<string | null> {
  if (!process.env.DATABASE_URL) return null;
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query("SELECT phone_e164 FROM users WHERE phone_e164 = ANY($1)", [candidates]);
    return (rows[0]?.phone_e164 as string | undefined) ?? null;
  } finally {
    await client.end();
  }
}

/** Saves addresses for the signed-in page's user through the real API (for tests that need a list or the cap). */
export async function seedAddresses(page: Page, count: number, origin = new URL(page.url()).origin) {
  for (let n = 1; n <= count; n += 1) {
    const response = await page.request.post(`${origin}/api/v1/me/addresses`, {
      headers: { origin, "content-type": "application/json" },
      data: { label: null, province: "Tehran", city: `City ${n}`, postalCode: String(1_000_000_000 + n), addressText: `Street ${n}`, recipientPhone: "09121112233" },
    });
    expect(response.status()).toBe(201);
  }
}

/** A connection allowed to switch triggers off (the ledger and order history are append-only by trigger). */
async function adminClient() {
  const appUrl = process.env.DATABASE_URL;
  if (!appUrl) throw new Error("DATABASE_URL is required for wallet data");
  // The admin URL names the maintenance database; the app's database name is the one to use.
  const url = new URL(process.env.DATABASE_ADMIN_URL ?? appUrl);
  url.pathname = new URL(appUrl).pathname;
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  return client;
}

/** Removes everything the wallet and payment factories created for a test account. */
export async function removeWalletData(phone: string) {
  if (!process.env.DATABASE_URL) return;
  const client = await adminClient();
  try {
    const user = "(SELECT id FROM users WHERE phone_e164 = $1)";
    const account = `(SELECT id FROM wallet_accounts WHERE user_id IN ${user})`;
    const intent = `(SELECT id FROM payment_intents WHERE user_id IN ${user})`;
    const order = `(SELECT id FROM orders WHERE user_id IN ${user})`;
    const tables = ["payment_reconciliation_cases", "wallet_holds", "wallet_ledger_entries", "payment_attempts", "payment_intents", "wallet_accounts", "order_state_history", "order_items", "orders"];
    for (const table of tables) await client.query(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
    await client.query(`DELETE FROM payment_reconciliation_cases WHERE payment_intent_id IN ${intent}`, [phone]);
    await client.query(`DELETE FROM wallet_holds WHERE wallet_account_id IN ${account}`, [phone]);
    await client.query(`DELETE FROM wallet_ledger_entries WHERE wallet_account_id IN ${account}`, [phone]);
    await client.query(`DELETE FROM payment_attempts WHERE intent_id IN ${intent}`, [phone]);
    await client.query(`DELETE FROM payment_intents WHERE user_id IN ${user}`, [phone]);
    await client.query(`DELETE FROM wallet_accounts WHERE user_id IN ${user}`, [phone]);
    await client.query(`DELETE FROM order_state_history WHERE order_id IN ${order}`, [phone]);
    await client.query(`DELETE FROM order_items WHERE order_id IN ${order}`, [phone]);
    await client.query(`DELETE FROM orders WHERE user_id IN ${user}`, [phone]);
    for (const table of tables) await client.query(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
  } finally {
    await client.end();
  }
}

/** Runs wallet seeding for the test account (it must have signed in, so its user row exists). */
export async function seedWallet<T>(phone: string, run: (factory: ReturnType<typeof createWalletFactory>, userId: string) => Promise<T>): Promise<T> {
  const client = await adminClient();
  try {
    const userId = (await client.query("SELECT id FROM users WHERE phone_e164 = $1", [phone])).rows[0]?.id as string | undefined;
    if (!userId) throw new Error("sign the test account in before seeding its wallet");
    return await run(createWalletFactory(async (sql, params = []) => (await client.query(sql, params)).rows as Record<string, unknown>[]), userId);
  } finally {
    await client.end();
  }
}
