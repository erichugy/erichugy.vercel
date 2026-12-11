import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

let cachedSql: NeonQueryFunction<false, false> | null = null;

export const isDatabaseConfigured = () => Boolean(process.env.DATABASE_URL);

export function getSql(): NeonQueryFunction<false, false> {
  if (cachedSql) return cachedSql;

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not configured");

  cachedSql = neon(url);
  return cachedSql;
}
