import { NextRequest, NextResponse } from "next/server";

import { getRoutingEnv } from "@/lib/routing-env";

const tenantSlugPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const reservedSubdomains = new Set(["www", "app", "dashboard", "api", "admin", "support"]);

type ParsedHost = { hostname: string; port?: number };

function parseHost(rawHost: string | null): ParsedHost | null {
  if (!rawHost || rawHost.length > 260 || /[\s,/@?#\\]/.test(rawHost)) return null;

  const match = /^([a-z0-9.-]+)(?::([0-9]{1,5}))?$/i.exec(rawHost.trim());
  if (!match) return null;

  const hostname = match[1].toLowerCase().replace(/\.$/, "");
  const port = match[2] ? Number(match[2]) : undefined;
  if (port !== undefined && (port < 1 || port > 65535)) return null;
  if (hostname.length > 253 || hostname.includes("..")) return null;

  return { hostname, port };
}

function notFound(): NextResponse {
  return NextResponse.json(
    { error: "Not found" },
    { status: 404, headers: { "cache-control": "no-store" } },
  );
}

function securityHeaders(
  response: NextResponse,
  contentSecurityPolicy: string,
  requestId: string,
  isProduction: boolean,
) {
  response.headers.set("Content-Security-Policy", contentSecurityPolicy);
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(self)");
  response.headers.set("X-Request-Id", requestId);

  if (isProduction) {
    response.headers.set(
      "Strict-Transport-Security",
      "max-age=63072000; includeSubDomains; preload",
    );
  }

  return response;
}

export function middleware(request: NextRequest): NextResponse {
  const env = getRoutingEnv();
  const requestId = crypto.randomUUID();
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const isProduction = env.NODE_ENV === "production";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isProduction ? "" : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://api.stripe.com https://*.stripe.com",
    "frame-src 'self' https://js.stripe.com https://hooks.stripe.com https://*.stripe.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isProduction ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  // Never accept tenant identity hints supplied by a browser or an upstream caller.
  requestHeaders.delete("x-tenant-slug");
  requestHeaders.delete("x-tenant-id");
  requestHeaders.set("x-request-id", requestId);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const host = parseHost(request.headers.get("host"));
  if (!host || (isProduction && host.port !== undefined && host.port !== 443)) {
    return securityHeaders(notFound(), csp, requestId, isProduction);
  }

  const domain = env.APP_DOMAIN;
  let tenantSlug: string | undefined;
  let isPlatformHost = host.hostname === domain;

  if (!isPlatformHost && host.hostname === `www.${domain}`) {
    isPlatformHost = true;
  }

  if (!isPlatformHost && host.hostname.endsWith(`.${domain}`)) {
    const subdomain = host.hostname.slice(0, -domain.length - 1);
    if (!subdomain.includes(".") && reservedSubdomains.has(subdomain)) {
      isPlatformHost = true;
    } else if (!subdomain.includes(".") && tenantSlugPattern.test(subdomain)) {
      tenantSlug = subdomain;
    }
  }

  // Local development uses localhost or {tenant}.localhost.
  if (domain === "localhost" && host.hostname.endsWith(".localhost")) {
    const subdomain = host.hostname.slice(0, -".localhost".length);
    if (!subdomain.includes(".") && reservedSubdomains.has(subdomain)) {
      isPlatformHost = true;
    } else if (!subdomain.includes(".") && tenantSlugPattern.test(subdomain)) {
      tenantSlug = subdomain;
    }
  }

  if (!isPlatformHost && !tenantSlug) {
    return securityHeaders(notFound(), csp, requestId, isProduction);
  }

  const url = request.nextUrl.clone();
  const internalTenantPath = /^\/tenant(?:\/|$)/.test(url.pathname);
  if (isPlatformHost && internalTenantPath) {
    return securityHeaders(notFound(), csp, requestId, isProduction);
  }

  let response: NextResponse;
  if (tenantSlug) {
    requestHeaders.set("x-tenant-slug", tenantSlug);
    if (url.pathname.startsWith("/api/")) {
      response = NextResponse.next({ request: { headers: requestHeaders } });
    } else {
      url.pathname = `/tenant/${tenantSlug}${url.pathname === "/" ? "" : url.pathname}`;
      response = NextResponse.rewrite(url, { request: { headers: requestHeaders } });
    }
  } else {
    response = NextResponse.next({ request: { headers: requestHeaders } });
  }

  return securityHeaders(response, csp, requestId, isProduction);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)"],
};
