import { prisma } from "../lib/prisma";

// An explicit second test-only target; never accept an arbitrary DATABASE_URL.
export async function assertSyncCriticalPostgresTarget(): Promise<boolean> {
  if (process.env.SYNC_CRITICAL_PG !== "1") return false;
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (url.hostname !== "127.0.0.1" || url.port !== "25432" ||
      url.pathname !== "/repetition_test" || url.username !== "repetition_owner") {
    throw new Error("ISOLATED_SYNC_CRITICAL_DATABASE_REQUIRED");
  }
  const [target] = await prisma.$queryRaw<Array<{
    database: string; role: string; address: string; port: number;
  }>>`SELECT current_database() AS database, current_user AS role,
      host(inet_server_addr()) AS address, inet_server_port()::int AS port`;
  if (target?.database !== "repetition_test" || target.role !== "repetition_owner" ||
      target.address !== "127.0.0.1" || target.port !== 25432) {
    throw new Error("CONNECTED_SYNC_CRITICAL_DATABASE_MISMATCH");
  }
  return true;
}
