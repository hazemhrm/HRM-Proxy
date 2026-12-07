import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 20;

// This first iteration is deliberately limited to public GET/HEAD content.
// It does not forward browser cookies, Authorization headers, or form submissions.
const UPSTREAM = new URL("https://sprix-portal.com/");
const ALLOWED_HOST = "sprix-portal.com";
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 15_000;

function safePath(segments: string[]) {
  const decoded = segments.map((segment) => decodeURIComponent(segment));
  if (decoded.some((part) => part === "." || part === ".." || part.includes("\\") || /[\u0000-\u001f]/.test(part))) {
    throw new Error("Invalid path");
  }
  return decoded.map(encodeURIComponent).join("/");
}

async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  try {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return NextResponse.json({ error: "This integration currently supports read-only requests." }, { status: 405 });
    }

    const { path = [] } = await context.params;
    const upstreamUrl = new URL(safePath(path), UPSTREAM);
    upstreamUrl.search = request.nextUrl.search;

    // The destination is constructed from a fixed origin; user input can only select a path.
    if (upstreamUrl.protocol !== "https:" || upstreamUrl.hostname !== ALLOWED_HOST || upstreamUrl.port) {
      return NextResponse.json({ error: "Destination is not allowed." }, { status: 403 });
    }

    const upstream = await fetch(upstreamUrl, {
      method: request.method,
      redirect: "manual",
      cache: "no-store",
      headers: {
        accept: request.headers.get("accept") ?? "*/*",
        "accept-language": request.headers.get("accept-language") ?? "ar,en;q=0.8",
        "user-agent": "HRM-Proxy/1.0 (authorized integration)",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    // Never follow redirects to a different host. Same-host redirects are returned to the client.
    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get("location");
      if (!location) return new NextResponse(null, { status: upstream.status });
      const redirectUrl = new URL(location, upstreamUrl);
      if (redirectUrl.protocol !== "https:" || redirectUrl.hostname !== ALLOWED_HOST || redirectUrl.port) {
        return NextResponse.json({ error: "The upstream site redirected outside the approved host." }, { status: 502 });
      }
      return NextResponse.redirect(new URL("/api/sprix/" + redirectUrl.pathname.replace(/^\//, "") + redirectUrl.search, request.url), upstream.status);
    }

    const contentLength = Number(upstream.headers.get("content-length") ?? "0");
    if (contentLength > MAX_RESPONSE_BYTES) {
      return NextResponse.json({ error: "Upstream response exceeds the configured size limit." }, { status: 413 });
    }

    const headers = new Headers();
    for (const name of ["content-type", "cache-control", "etag", "last-modified", "content-language", "content-security-policy", "x-frame-options", "permissions-policy"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    headers.set("x-content-type-options", "nosniff");
    headers.set("cache-control", "no-store");

    if (request.method === "HEAD" || !upstream.body) {
      return new NextResponse(null, { status: upstream.status, headers });
    }

    const reader = upstream.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        return NextResponse.json({ error: "Upstream response exceeds the configured size limit." }, { status: 413 });
      }
      chunks.push(value);
    }
    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new NextResponse(body, { status: upstream.status, headers });
  } catch (error) {
    const message = error instanceof Error && error.name === "TimeoutError"
      ? "The upstream site took too long to respond."
      : "Could not retrieve content from the approved upstream site.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export const GET = handle;
export const HEAD = handle;
