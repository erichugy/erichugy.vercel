import { functionBaseUrl } from "@neon/env";

// Calls a Neon Function deployed on this app's branch (see neon.ts).
export function callFunction(slug: string, path = "/", init?: RequestInit) {
  return fetch(`${functionBaseUrl(slug)}${path}`, init);
}
