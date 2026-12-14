import { Prisma } from "@prisma/client";

export async function lockEntityRecordsForUpdate(
  tx: Prisma.TransactionClient,
  recordIds: string[],
  entityTypeId: string,
) {
  const ids = [...new Set(recordIds)].sort();
  if (!ids.length) return;
  await tx.$queryRaw(Prisma.sql`
    SELECT "id" FROM "EntityRecord"
    WHERE "entityTypeId" = ${entityTypeId} AND "id" IN (${Prisma.join(ids)})
    ORDER BY "id" FOR UPDATE
  `);
}

export async function lockEntityRecordForUpdate(
  tx: Prisma.TransactionClient,
  recordId: string,
  entityTypeId: string,
) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT "id"
    FROM "EntityRecord"
    WHERE "id" = ${recordId}
      AND "entityTypeId" = ${entityTypeId}
    FOR UPDATE
  `);

  return rows.length > 0;
}
