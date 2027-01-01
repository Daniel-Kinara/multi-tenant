import { toNextJsHandler } from "better-auth/next-js";

import { auth } from "@/lib/auth";
import { shouldRateLimitAuthRequest } from "@/lib/auth-rate-limit";
import { rateLimitResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";

const handlers = toNextJsHandler(auth);

function wrapAuthHandler(handler: (request: Request) => Promise<Response>) {
  return async (request: Request): Promise<Response> => {
    if (shouldRateLimitAuthRequest(request)) {
      const blocked = await rateLimitResponse(request, "auth", 12, 60);
      if (blocked) return blocked;
    }
    return handler(request);
  };
}

export const GET = wrapAuthHandler(handlers.GET);
export const POST = wrapAuthHandler(handlers.POST);
