import axios from "axios";
import * as cheerio from "cheerio";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 20;

// This is a deliberately restricted, read-only fetch bridge.
// Only the two explicitly approved public hosts can be requested.
const APPROVED_SITES = {
  learning: "egy.learning.programming-sc.com",
  sprix: "sprix-portal.com",
} as const;

type SiteKey = keyof typeof APPROVED_SITES;
const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 15_000;

function getTarget(siteValue: string | null, urlValue: string | null) {
  if (!siteValue || !Object.hasOwn(APPROVED_SITES, siteValue) || !urlValue) {
    throw new Error("Choose an approved site and provide its URL.");
  }

  const site = siteValue as SiteKey;
  const host = APPROVED_SITES[site];
  const target = new URL(urlValue, `https://${host}/`);

  if (
    target.protocol !== "https:" ||
    target.hostname !== host ||
    target.port ||
    target.username ||
    target.password
  ) {
    throw new Error("This destination is not on the approved-site list.");
  }

  return { site, host, target };
}

function proxiedUrl(site: SiteKey, rawUrl: string, base: URL, host: string) {
  try {
    const resolved = new URL(rawUrl, base);
    if (
      resolved.protocol !== "https:" ||
      resolved.hostname !== host ||
      resolved.port ||
      resolved.username ||
      resolved.password
    ) return rawUrl;

    return `/api/proxy?site=${site}&url=${encodeURIComponent(
      resolved.pathname + resolved.search + resolved.hash
    )}`;
  } catch {
    return rawUrl;
  }
}

async function handle(request: NextRequest) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return NextResponse.json(
      { error: "This integration is read-only and supports GET/HEAD only." },
      { status: 405 }
    );
  }

  try {
    const { site, host, target } = getTarget(
      request.nextUrl.searchParams.get("site"),
      request.nextUrl.searchParams.get("url")
    );

    const upstream = await axios.request<ArrayBuffer>({
      url: target.toString(),
      method: request.method,
      responseType: "arraybuffer",
      timeout: TIMEOUT_MS,
      maxRedirects: 0,
      maxContentLength: MAX_BYTES,
      maxBodyLength: MAX_BYTES,
      validateStatus: () => true,
      headers: {
        Accept: request.headers.get("accept") ?? "*/*",
        "Accept-Language": request.headers.get("accept-language") ?? "ar,en;q=0.8",
        "User-Agent": "Mozilla/5.0 (compatible; HRM-Proxy/1.0)",
      },
    });

    if (upstream.status >= 300 && upstream.status < 400) {
      return NextResponse.json(
        { error: "The destination redirected. Redirects are not followed by this restricted bridge." },
        { status: 502 }
      );
    }

    const bytes = Buffer.from(upstream.data);
    if (bytes.byteLength > MAX_BYTES) {
      return NextResponse.json({ error: "The response is larger than the allowed limit." }, { status: 413 });
    }

    const contentType = String(upstream.headers["content-type"] ?? "application/octet-stream");
    const headers = new Headers({
      "Content-Type": contentType,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });

    for (const name of ["content-language", "etag", "last-modified"]) {
      const value = upstream.headers[name];
      if (typeof value === "string") headers.set(name, value);
    }

    if (request.method === "HEAD") {
      return new NextResponse(null, { status: upstream.status, headers });
    }

    if (contentType.toLowerCase().includes("text/html")) {
      const html = bytes.toString("utf8");
      const $ = cheerio.load(html);
      const base = new URL(target.toString());

      // Rewrite same-origin navigation and common page assets only.
      // Third-party resources remain untouched; no attempt is made to bypass their policies.
      $("a[href], img[src], script[src], iframe[src], link[href], source[src]").each((_, element) => {
        const node = $(element);
        const attribute = node.is("a, link") ? "href" : "src";
        const value = node.attr(attribute);
        if (value) node.attr(attribute, proxiedUrl(site, value, base, host));
      });

      headers.set("Content-Type", "text/html; charset=utf-8");
      return new NextResponse($.html(), { status: upstream.status, headers });
    }

    return new NextResponse(bytes, { status: upstream.status, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to fetch the approved site.";
    const status = message.includes("approved") || message.includes("Choose") ? 400 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}

export const GET = handle;
export const HEAD = handle;
