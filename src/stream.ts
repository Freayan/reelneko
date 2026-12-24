// Anivexa API v2 stream resolver.
// Configure VITE_ANIVEXA_API with the deployed API's base URL.
export const DEFAULT_API_BASE = "https://YOUR-ANIVEXA-API.example";

export type ResolvedStream = {
  url: string;
  referer: string;
  origin?: string;
  quality?: string;
  provider: string;
  type: "hls" | "mp4";
  playlistKey?: string;
  flixCloud?: boolean;
  subtitles?: unknown[];
};

const PROVIDERS = [
  "anihq",
  "reanime",
  "anikoto",
  "animegg",
  "animenosub",
  "anizone",
  "pahenime",
  "animesalt",
  "kaa",
  "animedunya",
  "animeonsen",
  "anipm",
  "animeheaven",
  "mmani",
] as const;

type Provider = (typeof PROVIDERS)[number];
type JsonObject = Record<string, unknown>;

function apiBase() {
  const base = (import.meta.env.VITE_ANIVEXA_API || DEFAULT_API_BASE).replace(/\/$/, "");
  if (base.includes("YOUR-ANIVEXA-API.example")) {
    throw new Error("Streaming is not configured yet. Set VITE_ANIVEXA_API to your deployed Anivexa API URL.");
  }
  return base;
}

function asObject(value: unknown): JsonObject | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : null;
}

function isPlayableUrl(value: string, type: unknown): value is string {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    const path = url.pathname.toLowerCase();
    if (/\.(m3u8|mp4)$/.test(path)) return true;
    return type === "hls" || type === "mp4";
  } catch {
    return false;
  }
}

function providerEpisodeData(value: unknown): JsonObject | null {
  const wrapper = asObject(value);
  if (!wrapper || wrapper.ok === false) return null;
  return asObject(wrapper.data) ?? wrapper;
}

function hasRequestedEpisode(value: unknown, audio: "sub" | "dub", episode: number): boolean {
  const data = providerEpisodeData(value);
  if (!data) return false;
  const episodeGroups = asObject(data.episodes);
  const list = episodeGroups?.[audio];
  if (!Array.isArray(list)) return true;
  return list.some((entry) => {
    const item = asObject(entry);
    return item !== null && Number(item.number) === episode;
  });
}

function collectStreamCandidates(value: unknown, output: JsonObject[], depth = 0) {
  if (depth > 8 || value == null) return;
  if (Array.isArray(value)) {
    for (const item of value) collectStreamCandidates(item, output, depth + 1);
    return;
  }

  const object = asObject(value);
  if (!object) return;
  output.push(object);
  for (const child of Object.values(object)) {
    if (Array.isArray(child) || asObject(child)) collectStreamCandidates(child, output, depth + 1);
  }
}

function normalize(data: unknown, fallbackProvider: Provider): ResolvedStream[] {
  const objects: JsonObject[] = [];
  collectStreamCandidates(data, objects);

  const streams: ResolvedStream[] = [];
  for (const item of objects) {
    const typeValue = typeof item.type === "string" ? item.type.toLowerCase() : "";
    if (typeValue === "embed" || typeValue === "dash" || typeValue === "mpd") continue;

    const headers = asObject(item.headers) ?? {};
    const rawUrl = [item.url, item.streamUrl, ...(Array.isArray(item.streams) ? [] : [item.stream_url]), item.file, item.src, item.link, item.source]
      .find((value): value is string => typeof value === "string" && value.trim().length > 0);
    if (!rawUrl || !isPlayableUrl(rawUrl, typeValue)) continue;

    try {
      const parsed = new URL(rawUrl);
      const refererValue = [item.referer, headers.Referer, headers.referer]
        .find((value): value is string => typeof value === "string" && value.trim().length > 0);
      const referer = refererValue || (fallbackProvider === "reanime" ? "https://flixcloud.cc/" : parsed.origin + "/");
      const originValue = [item.origin, headers.Origin, headers.origin]
        .find((value): value is string => typeof value === "string" && value.trim().length > 0);
      const origin = originValue || (() => {
        try { return new URL(referer).origin; } catch { return parsed.origin; }
      })();
      const providerValue = [item.server, item.provider, item.name, item.label]
        .find((value): value is string => typeof value === "string" && value.trim().length > 0);
      const qualityValue = [item.quality, item.resolution, item.label]
        .find((value): value is string | number => (typeof value === "string" && value.trim().length > 0) || typeof value === "number");
      const key = fallbackProvider === "reanime"
        ? [item.playlist_key, item.playlistKey, item.key]
          .find((value): value is string => typeof value === "string" && value.length > 0)
        : undefined;
      const type: "hls" | "mp4" = typeValue === "mp4" || /\.mp4$/i.test(parsed.pathname) ? "mp4" : "hls";

      streams.push({
        url: parsed.href,
        referer,
        origin,
        provider: providerValue || fallbackProvider,
        type,
        ...(qualityValue !== undefined ? { quality: String(qualityValue) } : {}),
        ...(key ? { playlistKey: key } : {}),
        ...(fallbackProvider === "reanime" ? { flixCloud: true } : {}),
        ...(Array.isArray(item.subtitles) ? { subtitles: item.subtitles } : {}),
      });
    } catch {
      // Skip malformed source entries without failing the other providers.
    }
  }
  return streams;
}

async function getJson(url: string): Promise<unknown | null> {
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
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

  const base = apiBase();
  const id = encodeURIComponent(anilistId);
  const metadata = await getJson(base + "/episodes/" + id);
  if (!metadata) {
    throw new Error("The Anivexa API could not return episode data. Check that the API is deployed and reachable.");
  }

  const metadataObject = asObject(metadata);
  if (!metadataObject || metadataObject.error) {
    throw new Error("The Anivexa API returned an invalid episode response.");
  }

  // /episodes/:anilistId returns one { ok, data } result per provider.
  const availableProviders = PROVIDERS.filter((provider) =>
    Object.prototype.hasOwnProperty.call(metadataObject, provider)
    && hasRequestedEpisode(metadataObject[provider], audio, episode)
  );

  if (!availableProviders.length) {
    throw new Error("No provider lists episode " + episode + " in " + audio + " audio for this title.");
  }

  const resolved: ResolvedStream[] = [];
  const seen = new Set<string>();
  const errors: string[] = [];

  // Keep concurrent requests modest; some providers are slower than others.
  for (let start = 0; start < availableProviders.length; start += 4) {
    const batch = availableProviders.slice(start, start + 4);
    const results = await Promise.all(batch.map(async (provider) => {
      const path = "/watch/" + provider + "/" + id + "/" + audio + "/" + provider + "-" + encodeURIComponent(String(episode));
      const data = await getJson(base + path);
      return { provider, data };
    }));

    for (const result of results) {
      if (!result.data) {
        errors.push(result.provider);
        continue;
      }
      for (const stream of normalize(result.data, result.provider)) {
        if (seen.has(stream.url)) continue;
        seen.add(stream.url);
        resolved.push(stream);
      }
    }

    if (resolved.length >= 8) break;
  }

  if (!resolved.length) {
    const failed = errors.length ? " Providers that did not respond: " + errors.join(", ") + "." : "";
    throw new Error("Anivexa returned no supported HLS or MP4 source for episode " + episode + " (" + audio + ")." + failed);
  }

  return resolved.slice(0, 8);
}
