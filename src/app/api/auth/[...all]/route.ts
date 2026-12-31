import { toNextJsHandler } from "better-auth/next-js";

import { auth } from "@/lib/auth";
import { rateLimitResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";

const handlers = toNextJsHandler(auth);

function wrapAuthHandler(handler: (request: Request) => Promise<Response>) {
  return async (request: Request): Promise<Response> => {
    const blocked = await rateLimitResponse(request, "auth", 12, 60);
    return blocked ?? handler(request);
  };
}

export const GET = wrapAuthHandler(handlers.GET);
export const POST = wrapAuthHandler(handlers.POST);
