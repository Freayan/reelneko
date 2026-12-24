// Anivexa-compatible stream resolver. Set VITE_ANIVEXA_API in the deployment environment.
export const DEFAULT_API_BASE = "https://YOUR-ANIVEXA-API.example"; // Replace with your Anivexa-compatible API base URL.

export type StreamSource = {
  url: string;
  referer?: string;
  origin?: string;
  quality?: string;
  provider?: string;
};
export type ResolvedStream = {
  url: string;
  referer: string;
  origin?: string;
  quality?: string;
  provider?: string;
};

const PROVIDERS = ["kaa", "reanime", "allmanga", "anikoto", "animegg", "anineko", "anidb"];

function apiBase() {
  const base = (import.meta.env.VITE_ANIVEXA_API || DEFAULT_API_BASE).replace(/\/$/, "");
  if (base.includes("YOUR-ANIVEXA-API.example")) {
    throw new Error("Streaming is not configured yet. Set VITE_ANIVEXA_API to your Anivexa-compatible API URL.");
  }
  return base;
}

function collectObjects(value: unknown, output: Record<string, unknown>[], depth = 0) {
  if (depth > 7 || value == null) return;
  if (Array.isArray(value)) {
    for (const item of value) collectObjects(item, output, depth + 1);
  } else if (typeof value === "object") {
    const object = value as Record<string, unknown>;
    output.push(object);
    for (const child of Object.values(object)) collectObjects(child, output, depth + 1);
  }
}

function stringValue(...values: unknown[]) {
  return values.find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim();
}

function isPlayable(url: string) {
  try {
    const parsed = new URL(url);
    return (parsed.protocol === "https:" || parsed.protocol === "http:") && /\.(m3u8|mp4)$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function normalize(data: unknown, fallbackProvider: string): ResolvedStream[] {
  const objects: Record<string, unknown>[] = [];
  collectObjects(data, objects);
  const streams: ResolvedStream[] = [];
  for (const item of objects) {
    const headers = item.headers && typeof item.headers === "object" ? item.headers as Record<string, unknown> : {};
    const url = stringValue(item.url, item.file, item.link, item.src, item.source);
    if (!url || !isPlayable(url)) continue;
    try {
      const parsed = new URL(url);
      const referer = stringValue(item.referer, item.Referer, headers.Referer, headers.referer) || parsed.origin + "/";
      const origin = stringValue(item.origin, item.Origin, headers.Origin, headers.origin);
      const provider = stringValue(item.provider, item.server, item.name, item.label) || fallbackProvider;
      const quality = stringValue(item.quality, item.resolution);
      streams.push({ url, referer, ...(origin ? { origin } : {}), ...(quality ? { quality } : {}), provider });
    } catch { /* Ignore malformed stream URLs. */ }
  }
  return streams;
}

function providersFrom(data: unknown) {
  const objects: Record<string, unknown>[] = [];
  collectObjects(data, objects);
  const values = objects.flatMap(item => [item.provider, item.slug, item.server, item.name]);
  const providers = values.filter((value): value is string => typeof value === "string" && /^[a-z0-9_-]+$/i.test(value));
  return [...new Set([...providers, ...PROVIDERS])];
}

async function getJson(url: string): Promise<unknown | null> {
  try {
    const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

export async function resolveEpisodeStream(
  anilistId: string,
  episode: number,
  audio: "sub" | "dub" = "sub"
): Promise<ResolvedStream[]> {
  if (!/^\d+$/.test(anilistId) || !Number.isInteger(episode) || episode < 1) {
    throw new Error("A valid AniList ID and episode number are required.");
  }
  const base = apiBase(), id = encodeURIComponent(anilistId);
  const metadataPaths = ["/episodes/" + id, "/anime/anivexa/episodes/" + id];
  const metadata = await Promise.all(metadataPaths.map(path => getJson(base + path)));
  const providers = [...new Set(metadata.flatMap(data => data ? providersFrom(data) : PROVIDERS))];
  const resolved: ResolvedStream[] = [];
  const seen = new Set<string>();

  for (const provider of providers) {
    const slug = encodeURIComponent(provider);
    const ep = encodeURIComponent(provider + "-" + episode);
    const paths = [
      "/anime/anivexa/watch/" + slug + "/" + id + "/" + audio + "/" + ep,
      "/watch/" + slug + "/" + id + "/" + audio + "/" + ep
    ];
    for (const path of paths) {
      const data = await getJson(base + path);
      if (!data) continue;
      for (const stream of normalize(data, provider)) {
        if (!seen.has(stream.url)) { seen.add(stream.url); resolved.push(stream); }
      }
      if (resolved.length >= 8) break;
    }
    if (resolved.length >= 8) break;
  }

  if (!resolved.length) {
    throw new Error("No " + audio + " stream was returned for AniList " + anilistId + ", episode " + episode + ". Check VITE_ANIVEXA_API and confirm that its provider endpoints support this ID.");
  }
  return resolved;
}
