import type { getDatabase } from "@netlify/database";

type DbClient = ReturnType<typeof getDatabase>;

export interface AuditEntry {
  tenantId: number | null;
  actorId?: number | null;
  actorEmail?: string;
  action: string;
  entityType?: string;
  entityId?: string | number;
  ipAddress?: string;
  metadata?: Record<string, unknown>;
}

export async function recordAudit(db: DbClient, entry: AuditEntry): Promise<void> {
  try {
    const metadataJson = JSON.stringify(entry.metadata ?? {});
    await db.sql`
      INSERT INTO audit_logs (
        tenant_id, actor_id, actor_email, action, entity_type, entity_id, ip_address, metadata
      ) VALUES (
        ${entry.tenantId},
        ${entry.actorId ?? null},
        ${entry.actorEmail ?? "anonymous"},
        ${entry.action},
        ${entry.entityType ?? ""},
        ${entry.entityId !== undefined ? String(entry.entityId) : ""},
        ${entry.ipAddress ?? ""},
        ${metadataJson}::jsonb
      )
    `;
  } catch (err) {
    console.warn("Audit log write failed:", err);
  }
}
