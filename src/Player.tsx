import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";

const API = "https://meguanime.com"; // the server must allow this site's origin (CORS)

type Track = { file?: string; label?: string; kind?: string; default?: boolean };
type Server = { label?: string; server?: string; source?: string; tracks?: Track[]; intro?: { start: number; end: number } };

// Like the TV app: up to 6 retries, starting 500 ms apart.
const retry = { maxNumRetry: 6, retryDelayMs: 500, maxRetryDelayMs: 4000 };
const policy = { default: { maxTimeToFirstByteMs: 15000, maxLoadTimeMs: 60000, timeoutRetry: retry, errorRetry: retry } };

// The main route first, then the fallback, the same order as the phone app.
async function findServers(id: string, ep: string, dub: boolean) {
  const i = encodeURIComponent(id), e = encodeURIComponent(ep);
  const paths = [`/api/stream?ani=${i}&ep=${e}${dub ? "&lang=dub" : ""}`, `/api/${dub ? "dub" : "anikoto"}?al=${i}&ep=${e}`];
  const notes: string[] = [];
  for (const path of paths) {
    const route = path.split("?")[0];
    try {
      const r = await fetch(API + path, { cache: "no-cache", signal: AbortSignal.timeout(10000) });
      if (!r.ok) { notes.push(`${route} answered HTTP ${r.status}`); continue; }
      const data = await r.json();
      const list: Server[] = data.providers?.length ? data.providers : [{ ...data, label: data.server }];
      const found = list.filter(s => /^https?:/.test(s.source ?? ""));
      if (found.length) return found;
      notes.push(`${route} had no video`);
    } catch (err) {
      const why = err instanceof TypeError ? "was blocked (CORS) or unreachable" : (err as Error).name === "TimeoutError" ? "timed out" : "sent an unreadable reply";
      notes.push(`${route} ${why}`);
    }
  }
  throw new Error(notes.join("; "));
}

export default function Player({ id, ep }: { id: string; ep: string }) {
  const video = useRef<HTMLVideoElement>(null), pos = useRef(0);
  const [dub, setDub] = useState(false), [tries, setTries] = useState(0);
  const [servers, setServers] = useState<Server[]>([]), [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [intro, setIntro] = useState(false);
  const server = servers[index];
  const subs = (server?.tracks ?? []).filter(t => t.file && /^(subtitles|captions)$/i.test(t.kind ?? "subtitles") && !/thumbnails/i.test(t.file));
  const marked = subs.findIndex(t => t.default);
  const chosen = marked >= 0 ? marked : dub ? -1 : subs.findIndex(t => /english/i.test(t.label ?? ""));

  useEffect(() => {
    let live = true;
    setServers([]); setIndex(0); setError(""); setLoading(true);
    findServers(id, ep, dub)
      .then(list => { if (live) setServers(list); })
      .catch((err: Error) => { if (live) { setError(`No stream found: ${err.message}.`); setLoading(false); } });
    return () => { live = false; };
  }, [id, ep, dub, tries]);

  useEffect(() => {
    const v = video.current!, src = server?.source;
    if (!src) return;
    const at = pos.current;
    let hls: Hls | undefined, recovered = false;
    const fail = (why: string) => {
      if (index + 1 < servers.length) setIndex(index + 1);
      else { setError(`Playback failed: ${why}.`); setLoading(false); }
    };
    const onError = () => { if (!hls) fail("the video could not be loaded"); };
    const onMeta = () => { if (!hls && at) v.currentTime = at; };
    setError(""); setLoading(true);
    v.addEventListener("error", onError);
    v.addEventListener("loadedmetadata", onMeta, { once: true });
    if (!/\.mp4/i.test(src) && Hls.isSupported()) {
      hls = new Hls({ startPosition: at || -1, manifestLoadPolicy: policy, playlistLoadPolicy: policy, fragLoadPolicy: policy });
      hls.on(Hls.Events.ERROR, (_, d) => {
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) { recovered = true; hls?.recoverMediaError(); return; }
        fail(d.response?.code ? `the video host answered HTTP ${d.response.code}` : `the video host was blocked or unreachable (${d.details})`);
      });
      hls.loadSource(src);
      hls.attachMedia(v);
    } else v.src = src;
    v.play().catch(() => setLoading(false));
    return () => {
      v.removeEventListener("error", onError);
      v.removeEventListener("loadedmetadata", onMeta);
      hls?.destroy();
      v.removeAttribute("src"); v.load();
    };
  }, [server]);

  return <>
    <div className="player">
      <video ref={video} controls playsInline crossOrigin="anonymous"
        onWaiting={() => setLoading(true)} onPlaying={() => setLoading(false)} onCanPlay={() => setLoading(false)}
        onTimeUpdate={ev => {
          const t = ev.currentTarget.currentTime, i = server?.intro;
          if (t > 0) pos.current = t;
          setIntro(!!i && t >= i.start && t < i.end);
        }}>
        {subs.map((t, n) => <track key={t.file} kind="subtitles" src={t.file} label={t.label ?? "Subtitles"} default={n === chosen} />)}
      </video>
    </div>
    {(error || loading) && <p role="status">{error || "Loading…"}</p>}
    <div className="ranges">
      {[false, true].map(d => <button key={String(d)} className="btn soft" aria-pressed={d === dub} onClick={() => setDub(d)}>{d ? "Dub" : "Sub"}</button>)}
      {servers.length > 1 && servers.map((s, n) => <button key={n} className="btn soft" aria-pressed={n === index} onClick={() => setIndex(n)}>{s.label ?? `Server ${n + 1}`}</button>)}
      {intro && <button className="btn" onClick={() => { video.current!.currentTime = server!.intro!.end; }}>Skip intro</button>}
      {error && <button className="btn soft" onClick={() => setTries(n => n + 1)}>Try again</button>}
    </div>
  </>;
}
