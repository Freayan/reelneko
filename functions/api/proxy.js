const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Range, Content-Type",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges"
};

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function isPrivateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true;
  if (/^(::1|fc[0-9a-f]{2}:|fe80:|fd[0-9a-f]{2}:)/i.test(host)) return true;
  const parts = host.split(".").map(Number);
  if (parts.length === 4 && parts.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) {
    return parts[0] === 10 || parts[0] === 127 || parts[0] === 0 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168) || parts[0] >= 224;
  }
  return false;
}

function proxyUrl(reference, targetUrl, referer, origin) {
  const resolved = new URL(reference, targetUrl);
  if (!["http:", "https:"].includes(resolved.protocol) || isPrivateHost(resolved.hostname)) return reference;
  const params = new URLSearchParams({ url: resolved.href, referer });
  if (origin) params.set("origin", origin);
  return "/api/proxy?" + params.toString();
}

function rewritePlaylist(text, targetUrl, referer, origin) {
  return text.split(/\r?\n/).map(line => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (!trimmed.startsWith("#")) return proxyUrl(trimmed, targetUrl, referer, origin);
    return line.replace(/URI="([^"]+)"/g, (_match, uri) =>
      'URI="' + proxyUrl(uri, targetUrl, referer, origin) + '"'
    );
  }).join("\n");
}

export async function onRequest({ request }) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: cors });

  const incoming = new URL(request.url);
  const rawUrl = incoming.searchParams.get("url");
  if (!rawUrl) return new Response("Missing required url query parameter.", { status: 400, headers: cors });

  let target;
  try {
    target = new URL(rawUrl);
    if (!["http:", "https:"].includes(target.protocol) || target.username || target.password || isPrivateHost(target.hostname)) {
      return new Response("Invalid upstream URL.", { status: 400, headers: cors });
    }
  } catch {
    return new Response("Invalid upstream URL.", { status: 400, headers: cors });
  }

  const suppliedReferer = incoming.searchParams.get("referer");
  const suppliedOrigin = incoming.searchParams.get("origin");
  const referer = suppliedReferer || (suppliedOrigin ? suppliedOrigin.replace(/\/$/, "") + "/" : target.origin + "/");
  let origin = "";
  try {
    const refererUrl = new URL(referer);
    if (!["http:", "https:"].includes(refererUrl.protocol)) throw new Error("Invalid referer");
    const originUrl = new URL(suppliedOrigin || refererUrl.origin);
    if (!["http:", "https:"].includes(originUrl.protocol)) throw new Error("Invalid origin");
    origin = originUrl.origin;
  } catch {
    return new Response("Invalid referer or origin URL.", { status: 400, headers: cors });
  }

  const headers = new Headers({ Referer: referer, Origin: origin, "User-Agent": USER_AGENT });
  const range = request.headers.get("Range");
  if (range) headers.set("Range", range);

  let upstream;
  try {
    upstream = await fetch(target.href, { headers, redirect: "follow" });
  } catch {
    return new Response("Upstream host could not be reached.", { status: 502, headers: cors });
  }

  try {
    const finalUrl = new URL(upstream.url || target.href);
    if (!["http:", "https:"].includes(finalUrl.protocol) || isPrivateHost(finalUrl.hostname)) {
      return new Response("Upstream redirect target is not allowed.", { status: 502, headers: cors });
    }
  } catch {
    return new Response("Upstream redirect target is invalid.", { status: 502, headers: cors });
  }

  const contentType = upstream.headers.get("Content-Type") || "";
  const isPlaylist = /mpegurl/i.test(contentType) || /\.m3u8$/i.test(target.pathname);
  if (!upstream.ok) {
    const responseHeaders = new Headers(cors);
    responseHeaders.set("Content-Type", contentType || "text/plain; charset=utf-8");
    const contentRange = upstream.headers.get("Content-Range");
    if (contentRange) responseHeaders.set("Content-Range", contentRange);
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: responseHeaders });
  }

  if (!isPlaylist) {
    const responseHeaders = new Headers(cors);
    responseHeaders.set("Content-Type", contentType || "video/mp2t");
    responseHeaders.set("Cache-Control", upstream.status === 200 || upstream.status === 206 ? "public, max-age=31536000, immutable" : "no-store");
    for (const name of ["Content-Length", "Content-Range", "Accept-Ranges"]) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  }

  const body = await upstream.text();
  const rewritten = rewritePlaylist(body, target.href, referer, origin);
  return new Response(rewritten, {
    status: upstream.status,
    headers: { ...cors, "Content-Type": "application/vnd.apple.mpegurl", "Cache-Control": "public, max-age=300" }
  });
}
