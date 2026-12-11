import { createNeonAuth } from "@neon/auth/next/server";

type NeonAuth = ReturnType<typeof createNeonAuth>;

let cachedAuth: NeonAuth | null = null;

export function getAuth(): NeonAuth {
  if (cachedAuth) return cachedAuth;

  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  const secret = process.env.NEON_AUTH_COOKIE_SECRET;
  if (!baseUrl || !secret) {
    throw new Error("NEON_AUTH_BASE_URL or NEON_AUTH_COOKIE_SECRET not configured");
  }

  cachedAuth = createNeonAuth({ baseUrl, cookies: { secret } });
  return cachedAuth;
}
