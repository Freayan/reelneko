import { useEffect, useRef, useState, type CSSProperties } from "react";
import Hls from "hls.js";
import { Maximize, Pause, Play, RotateCcw, RotateCw } from "lucide-react";

const API = "https://meguanime.com"; // must allow this site's origin (CORS)

type Track = { file?: string; label?: string; kind?: string; default?: boolean };
type Server = { id?: string; label?: string; source: string; tracks?: Track[]; intro?: { start: number; end: number } };
type Lang = "sub" | "dub";

async function findServers(id: string, ep: string, lang: Lang, signal: AbortSignal): Promise<Server[]> {
  const r = await fetch(`${API}/api/anikoto?al=${encodeURIComponent(id)}&ep=${encodeURIComponent(ep)}&lang=${lang}`, { cache: "no-cache", signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const data = await r.json();
  const list: Server[] = data.providers?.length ? data.providers : data.source ? [{ ...data, label: data.server }] : [];
  return list.filter(s => /^https?:/.test(s.source ?? ""));
}
const subtitleTracks = (s?: Server) => (s?.tracks ?? []).filter(t => t.file && /^(subtitles|captions)$/i.test(t.kind ?? "subtitles") && !/thumbnails/i.test(t.file));
const time = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
// Like the TV app: up to 6 retries, starting 500 ms apart.
const retry = { maxNumRetry: 6, retryDelayMs: 500, maxRetryDelayMs: 4000 };
const policy = { default: { maxTimeToFirstByteMs: 15000, maxLoadTimeMs: 60000, timeoutRetry: retry, errorRetry: retry } };

export function Player({ id, ep, art }: { id: string; ep: string; art: CSSProperties }) {
  const box = useRef<HTMLDivElement>(null), video = useRef<HTMLVideoElement>(null), pos = useRef(0);
  const [lang, setLang] = useState<Lang>("sub"), [tries, setTries] = useState(0);
  const [servers, setServers] = useState<Server[]>([]), [index, setIndex] = useState(0), [subs, setSubs] = useState(-1);
  const [error, setError] = useState(""), [busy, setBusy] = useState(true);
  const [playing, setPlaying] = useState(false), [at, setAt] = useState(0), [len, setLen] = useState(0);
  const [shown, setShown] = useState(true), [touch, setTouch] = useState(0);
  const server = servers[index], tracks = subtitleTracks(server);

  useEffect(() => {
    const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 20000);
    let live = true;
    setServers([]); setIndex(0); setError(""); setBusy(true);
    findServers(id, ep, lang, abort.signal).then(list => {
      if (!list.length) throw new Error("no servers");
      if (live) setServers(list);
    }).catch((e: Error) => {
      if (!live) return;
      const why = abort.signal.aborted ? "timed out" : e instanceof TypeError ? "server unreachable or blocked by CORS" : e.message;
      setBusy(false); setError(`No stream found (${why}).`);
    }).finally(() => clearTimeout(timer));
    return () => { live = false; clearTimeout(timer); abort.abort(); };
  }, [id, ep, lang, tries]);

  useEffect(() => {
    const v = video.current!;
    if (!server) return;
    const resume = pos.current, list = subtitleTracks(server);
    let hls: Hls | undefined;
    const fail = (why: string) => {
      if (index + 1 < servers.length) setIndex(index + 1);
      else { setBusy(false); setError(`Playback failed (${why}).`); }
    };
    const onError = () => { if (!hls) fail("video error"); };
    const restore = () => { if (!hls && resume) v.currentTime = resume; };
    const marked = list.findIndex(t => t.default);
    setSubs(marked >= 0 ? marked : lang === "sub" && list.length ? Math.max(0, list.findIndex(t => /english/i.test(t.label ?? ""))) : -1);
    setError(""); setBusy(true); setLen(0);
    v.addEventListener("error", onError);
    v.addEventListener("loadedmetadata", restore, { once: true });
    if (!/\.mp4/i.test(server.source) && Hls.isSupported()) {
      hls = new Hls({ startPosition: resume || -1, manifestLoadPolicy: policy, playlistLoadPolicy: policy, fragLoadPolicy: policy });
      hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) fail(d.response?.code ? `HTTP ${d.response.code}` : d.details); });
      hls.loadSource(server.source);
      hls.attachMedia(v);
    } else v.src = server.source;
    v.play().catch(() => setBusy(false));
    return () => {
      v.removeEventListener("error", onError);
      v.removeEventListener("loadedmetadata", restore);
      hls?.destroy();
      v.removeAttribute("src"); v.load();
    };
  }, [server]);

  useEffect(() => {
    video.current!.querySelectorAll("track").forEach((el, i) => { el.track.mode = i === subs ? "showing" : "disabled"; });
  }, [subs, server]);
  useEffect(() => {
    if (!playing || !shown) return;
    const t = setTimeout(() => setShown(false), 3000);
    return () => clearTimeout(t);
  }, [playing, shown, touch]);

  const toggle = () => { const v = video.current!; if (v.paused) v.play().catch(() => {}); else v.pause(); };
  const skip = (d: number) => { video.current!.currentTime += d; };
  const full = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if ("requestFullscreen" in box.current!) (box.current as HTMLDivElement).requestFullscreen();
    else (video.current as HTMLVideoElement & { webkitEnterFullscreen?: () => void }).webkitEnterFullscreen?.();
  };
  const inIntro = server?.intro && at >= server.intro.start && at < server.intro.end;

  return <>
    <div ref={box} className={`player art${shown || !playing ? "" : " hide"}`} style={art} onPointerDown={() => setTouch(n => n + 1)}>
      <video ref={video} playsInline crossOrigin="anonymous" style={len ? { background: "#000" } : undefined}
        onClick={() => setShown(s => !s)} onPlay={() => setPlaying(true)} onPause={() => { setPlaying(false); setShown(true); }}
        onWaiting={() => setBusy(true)} onPlaying={() => setBusy(false)} onCanPlay={() => setBusy(false)}
        onDurationChange={e => setLen(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onTimeUpdate={e => { const t = e.currentTarget.currentTime; if (t > 0) pos.current = t; setAt(t); }}>
        {tracks.map(t => <track key={t.file} kind="subtitles" src={t.file} label={t.label ?? "Subtitles"} />)}
      </video>
      {error ? <div className="note"><p>{error}</p><button className="btn soft" onClick={() => setTries(n => n + 1)}>Try again</button></div>
        : <div className="controls">
          <button className="round" aria-label="Back 10 seconds" onClick={() => skip(-10)}><RotateCcw size={20} /></button>
          <button className="round big" aria-label={playing ? "Pause" : "Play"} onClick={toggle}>{playing ? <Pause /> : <Play />}</button>
          <button className="round" aria-label="Forward 10 seconds" onClick={() => skip(10)}><RotateCw size={20} /></button>
        </div>}
      {busy && !error && <span className="badge">Loading…</span>}
      <button className="round full" aria-label="Full screen" onClick={full}><Maximize size={18} /></button>
      <div className="seek"><span>{time(at)}</span><input type="range" aria-label="Seek" max={len || 1} step="any" value={at} style={{ "--p": `${len ? at / len * 100 : 0}%` } as CSSProperties} onChange={e => { video.current!.currentTime = +e.target.value; }} /><span>{time(len)}</span></div>
    </div>
    <div className="ranges opts" aria-label="Audio">
      {(["sub", "dub"] as const).map(l => <button key={l} className="btn soft" aria-pressed={l === lang} onClick={() => setLang(l)}>{l === "sub" ? "Sub" : "Dub"}</button>)}
      {inIntro && <button className="btn" onClick={() => { video.current!.currentTime = server.intro!.end; }}>Skip intro</button>}
    </div>
    {servers.length > 1 && <div className="ranges opts" aria-label="Server">
      {servers.map((s, i) => <button key={i} className="btn soft" aria-pressed={i === index} onClick={() => setIndex(i)}>{s.label ?? s.id ?? `Server ${i + 1}`}</button>)}
    </div>}
    {tracks.length > 0 && <div className="ranges opts" aria-label="Subtitles">
      {["Off", ...tracks.map(t => t.label ?? "Subtitles")].map((name, i) => <button key={i} className="btn soft" aria-pressed={i - 1 === subs} onClick={() => setSubs(i - 1)}>{name}</button>)}
    </div>}
  </>;
}
