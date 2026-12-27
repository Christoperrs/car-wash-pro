import type { getDatabase } from "@netlify/database";

type DbClient = ReturnType<typeof getDatabase>;

export interface PublicTenant {
  id: number;
  slug: string;
  name: string;
  currency: string;
  taxRate: number;
}

const SLUG_RE = /^[a-z0-9-]{2,40}$/;

export async function resolvePublicTenant(db: DbClient, req: Request): Promise<PublicTenant | null> {
  const url = new URL(req.url);
  const rawSlug = url.searchParams.get("tenant")?.trim().toLowerCase() || "prowash";
  const slug = SLUG_RE.test(rawSlug) ? rawSlug : "prowash";

  const rows = await db.sql<PublicTenant>`
    SELECT id, slug, name, currency, tax_rate::float8 AS "taxRate"
    FROM tenants
    WHERE slug = ${slug} AND status <> 'suspended'
    LIMIT 1
  `;
  return rows[0] ?? null;
}
