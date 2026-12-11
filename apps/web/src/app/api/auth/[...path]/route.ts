import { type NextRequest } from "next/server";

import { getAuth } from "@/services/neon-auth";

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

function forward(req: NextRequest, ctx: RouteContext) {
  const handlers = getAuth().handler();
  return handlers[req.method as keyof typeof handlers](req, ctx);
}

export {
  forward as GET,
  forward as POST,
  forward as PUT,
  forward as PATCH,
  forward as DELETE,
};
