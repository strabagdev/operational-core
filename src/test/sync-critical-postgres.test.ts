import { afterEach, beforeEach, expect, it, vi } from "vitest";
const sql = vi.hoisted(() => vi.fn());
vi.mock("../lib/prisma", () => ({ prisma: { $queryRaw: sql } }));
import { assertSyncCriticalPostgresTarget } from "./sync-critical-postgres";
const url = "postgresql://repetition_owner@127.0.0.1:25432/repetition_test";
const target = { database: "repetition_test", role: "repetition_owner", address: "127.0.0.1", port: 25432 };
beforeEach(() => { sql.mockReset(); vi.stubEnv("SYNC_CRITICAL_PG", "1"); vi.stubEnv("DATABASE_URL", url); });
afterEach(() => vi.unstubAllEnvs());
it("keeps the previous guard responsible when opt-in is absent", async () => {
  vi.stubEnv("SYNC_CRITICAL_PG", "0");
  expect(await assertSyncCriticalPostgresTarget()).toBe(false); expect(sql).not.toHaveBeenCalled();
});
it.each([
  url.replace("127.0.0.1", "database.example.invalid"),
  url.replace("25432", "5432"),
  url.replace("repetition_owner", "postgres"),
  url.replace("repetition_test", "production"),
])("rejects an unapproved URL before connecting: %s", async databaseUrl => {
  vi.stubEnv("DATABASE_URL", databaseUrl);
  await expect(assertSyncCriticalPostgresTarget()).rejects.toThrow("ISOLATED_SYNC_CRITICAL_DATABASE_REQUIRED");
  expect(sql).not.toHaveBeenCalled();
});
it.each([
  { ...target, database: "production" }, { ...target, role: "postgres" },
  { ...target, address: "10.0.0.1" }, { ...target, port: 5432 },
])("rejects an unexpected actual connection even with the approved URL: %j", async actual => {
  sql.mockResolvedValue([actual]);
  await expect(assertSyncCriticalPostgresTarget()).rejects.toThrow("CONNECTED_SYNC_CRITICAL_DATABASE_MISMATCH");
});
it("accepts only the verified disposable connection", async () => {
  sql.mockResolvedValue([target]); expect(await assertSyncCriticalPostgresTarget()).toBe(true);
});
