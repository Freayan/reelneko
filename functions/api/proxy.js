const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Range, Content-Type",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges"
};

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const FLIX_SEGMENT_KEY = Uint8Array.from([
  157, 42, 241, 71, 179, 142, 92, 112,
  166, 25, 228, 59, 216, 98, 15, 197
]);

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

function proxyUrl(reference, targetUrl, referer, origin, playlistKey, flixMode) {
  const resolved = new URL(reference, targetUrl);
  if (!["http:", "https:"].includes(resolved.protocol) || isPrivateHost(resolved.hostname)) return reference;
  const params = new URLSearchParams({ url: resolved.href, referer });
  if (origin) params.set("origin", origin);
  if (playlistKey) params.set("playlist_key", playlistKey);
  if (flixMode) params.set("flix", "1");
  return "/api/proxy?" + params.toString();
}

function rewritePlaylist(text, targetUrl, referer, origin, playlistKey, flixMode) {
  return text.split(/\r?\n/).map(line => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (!trimmed.startsWith("#")) return proxyUrl(trimmed, targetUrl, referer, origin, playlistKey, flixMode);
    return line.replace(/URI="([^"]+)"/g, (_match, uri) =>
      'URI="' + proxyUrl(uri, targetUrl, referer, origin, playlistKey, flixMode) + '"'
    );
  }).join("\n");
}

function decodeBase64(value) {
  const normalized = value.replace(/\s/g, "");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function decodeFlixManifest(body, playlistKey) {
  const plain = body.replace(/^\uFEFF/, "").trim();
  if (plain.startsWith("#EXTM3U") || !playlistKey) return body;

  try {
    const key = decodeBase64(playlistKey);
    const payload = decodeBase64(plain);
    if (!key.length || !payload.length) return body;
    for (let index = 0; index < payload.length; index++) payload[index] ^= key[index % key.length];
    const decoded = new TextDecoder().decode(payload).trim();
    return decoded.startsWith("#EXTM3U") ? decoded : body;
  } catch {
    return body;
  }
}

function unwrapFlixImageSegment(bytes) {
  let offset = 0;
  let needsXor = false;

  const isWebp = bytes.length > 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  const isPng = bytes.length > 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;

  if (isWebp) {
    offset = 12;
    needsXor = bytes[offset] !== 0x47;
  } else if (isPng) {
    offset = 8;
    needsXor = bytes[offset] !== 0x47;
  }
  if (!offset) return null;

  const output = bytes.slice(offset);
  if (needsXor) {
    for (let index = 0; index < output.length; index++) {
      output[index] ^= FLIX_SEGMENT_KEY[index % FLIX_SEGMENT_KEY.length];
    }
  }
  return output;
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
  const playlistKey = incoming.searchParams.get("playlist_key") || "";
  const flixMode = incoming.searchParams.get("flix") === "1";
  if (playlistKey.length > 512) return new Response("Invalid playlist key.", { status: 400, headers: cors });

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
  const isPlaylist = /mpegurl/i.test(contentType) || /\.m3u8(?:$|[?#])/i.test(target.href);
  if (!upstream.ok) {
    const responseHeaders = new Headers(cors);
    responseHeaders.set("Content-Type", contentType || "text/plain; charset=utf-8");
    const contentRange = upstream.headers.get("Content-Range");
    if (contentRange) responseHeaders.set("Content-Range", contentRange);
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: responseHeaders });
  }

  if (!isPlaylist) {
    const shouldUnwrap = Boolean(playlistKey) && !range && /\.(png|webp)(?:$|[?#])/i.test(target.href);
    if (shouldUnwrap) {
      const bytes = new Uint8Array(await upstream.arrayBuffer());
      const unwrapped = unwrapFlixImageSegment(bytes);
      const responseHeaders = new Headers(cors);
      responseHeaders.set("Content-Type", unwrapped ? "video/mp2t" : (contentType || "application/octet-stream"));
      responseHeaders.set("Cache-Control", "public, max-age=31536000, immutable");
      if (unwrapped) responseHeaders.set("Content-Length", String(unwrapped.byteLength));
      return new Response(unwrapped || bytes, { status: upstream.status, headers: responseHeaders });
    }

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
  const decoded = playlistKey ? decodeFlixManifest(body, playlistKey) : body;
  const rewritten = rewritePlaylist(decoded, target.href, referer, origin, playlistKey, flixMode);
  return new Response(rewritten, {
    status: upstream.status,
    headers: { ...cors, "Content-Type": "application/vnd.apple.mpegurl", "Cache-Control": "public, max-age=300" }
  });
}
