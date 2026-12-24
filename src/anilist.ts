// AniList public catalogue: read-only, no login. Terms: https://docs.anilist.co/guide/terms-of-use
import { useEffect, useMemo, useState } from "react";

export type Anime = { id: string; title: string; cover: string; color: string; genres: string[]; year: number | null; episodes: number; score: number | null; about: string };
export type Media = { id: number; title: { english: string | null; romaji: string }; coverImage: { extraLarge: string; color: string | null }; genres: string[]; seasonYear: number | null; status: string; episodes: number | null; nextAiringEpisode: { episode: number } | null; averageScore: number | null; description: string | null };
export type Pages = Record<string, { media: Media[] }>;

const F = "id title{english romaji} coverImage{extraLarge color} genres seasonYear status episodes nextAiringEpisode{episode} averageScore description(asHtml:false)";
const list = (name: string, args: string) => `${name}:Page(perPage:12){media(type:ANIME,isAdult:false,${args}){${F}}}`;
export const HOME = `query($season:MediaSeason,$year:Int){${list("trending", "sort:TRENDING_DESC")} ${list("season", "season:$season,seasonYear:$year,sort:POPULARITY_DESC")} ${list("top", "sort:SCORE_DESC")}}`;
export const SEARCH = `query($q:String,$genre:String,$sort:[MediaSort]){results:Page(perPage:30){media(type:ANIME,isAdult:false,search:$q,genre:$genre,sort:$sort){${F}}}}`;
const TITLE = `query($id:Int){Media(id:$id,type:ANIME,isAdult:false){${F}}}`;

export const seen = new Map<string, Anime>();
const plain = (html: string) => (new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, "\n"), "text/html").body.textContent ?? "").replace(/\n{2,}/g, "\n\n").trim();
export function toAnime(m: Media): Anime {
  const a = { id: String(m.id), title: m.title.english ?? m.title.romaji, cover: m.coverImage.extraLarge, color: m.coverImage.color ?? "#1c1c1e", genres: m.genres, year: m.seasonYear,
    episodes: m.status === "NOT_YET_RELEASED" ? 0 : m.nextAiringEpisode ? m.nextAiringEpisode.episode - 1 : m.episodes ?? 0, score: m.averageScore, about: plain(m.description ?? "") };
  seen.set(a.id, a);
  return a;
}

const cache = new Map<string, Promise<unknown>>();
function request(body: string) {
  let p = cache.get(body);
  if (!p) {
    p = fetch("https://graphql.anilist.co", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body }).then(async r => {
      if (!r.ok) throw new Error(r.status === 429 ? "AniList is busy. Wait a minute, then try again." : r.status === 404 ? "Title not found." : "AniList couldn’t load this. Try again.");
      return (await r.json()).data;
    });
    p.catch(() => cache.delete(body));
    cache.set(body, p);
  }
  return p;
}
export function useAniList<T>(query: string | null, variables: object) {
  const [state, set] = useState<{ key?: string; data?: T; error?: string }>({});
  const [tries, setTries] = useState(0);
  const key = query ? JSON.stringify({ query, variables }) : "";
  useEffect(() => {
    if (!key) return;
    let live = true;
    request(key).then(data => live && set({ key, data: data as T }),
      (e: Error) => live && set({ key, error: e instanceof TypeError ? "Couldn’t reach AniList. Check your connection." : e.message }));
    return () => { live = false; };
  }, [key, tries]);
  const now = state.key === key ? state : {};
  return { data: now.data, error: now.error, retry: () => { set({}); setTries(t => t + 1); } };
}
export function useTitle(id: string) {
  const known = seen.get(id);
  const r = useAniList<{ Media: Media | null }>(known ? null : TITLE, { id: Number(id) });
  const a = useMemo(() => known ?? (r.data?.Media ? toAnime(r.data.Media) : undefined), [known, r.data?.Media]);
  const error = r.error ?? (r.data && !r.data.Media
    ? "This title is unavailable or not included in the general-audience catalogue."
    : undefined);
  return { ...r, a, error };
}
