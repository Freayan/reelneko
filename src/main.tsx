import { useEffect, useRef, useState, type PointerEvent } from "react";
import Hls from "hls.js";
import { createRoot } from "react-dom/client";
import { HashRouter, Link, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { Bell, Bookmark, Check, ChevronLeft, ChevronRight, Copy, Download, Flag, Heart, House, ListVideo, Play, Plus, Search, Server, Settings, SkipForward, SlidersHorizontal, Users, Volume2, X } from "lucide-react";
import { HOME, SEARCH, seen, toAnime, useAniList, useTitle, type Anime, type Pages } from "./anilist";
import { resolveEpisodeStream, type ResolvedStream } from "./stream";
import "./styles.css";

type List = { saved: string[]; toggle: (id: string) => void };
const tabs = [["/", "Home", House], ["/search", "Search", Search], ["/watchlist", "My list", Bookmark], ["/settings", "Settings", Settings]] as const;
const art = (a: Anime) => ({ backgroundImage: `url("${a.cover}")`, backgroundColor: a.color });
const GENRES = ["All", "Action", "Adventure", "Comedy", "Drama", "Fantasy", "Horror", "Mecha", "Music", "Mystery", "Psychological", "Romance", "Sci-Fi", "Slice of Life", "Sports", "Supernatural", "Thriller"];
const Status = ({ error, retry }: { error?: string; retry: () => void }) => error
  ? <div className="empty"><p>{error}</p><button className="btn soft" onClick={retry}>Try again</button></div>
  : <div className="grid" aria-label="Loading">{[0, 1, 2, 3, 4, 5].map(i => <div key={i} className="card"><div className="art loading" /></div>)}</div>;

// Adapted from MeguPhone/BitChord FloatingBottomBar.kt (GPL-3.0), modified 2026-12-24.
function Nav() {
  const { pathname } = useLocation(), go = useNavigate();
  const i = tabs.findIndex(t => t[0] === pathname);
  const [drag, setDrag] = useState<number | null>(null);
  const pill = useRef<HTMLSpanElement>(null), pos = useRef(Math.max(i, 0)), start = useRef<{ x: number; moved: boolean } | null>(null);
  const target = drag ?? i;
  useEffect(() => {
    if (target < 0) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let v = 0, last = performance.now(), id = 0;
    const tick = (now: number) => {
      const dt = Math.max(0, Math.min((now - last) / 1000, 0.032)); last = now;
      v += ((target - pos.current) * 380 - v * 31) * dt;
      pos.current += v * dt;
      if (still || (dt > 0 && Math.abs(target - pos.current) < 0.002 && Math.abs(v) < 0.02)) pos.current = target;
      const lag = Math.min(Math.abs(target - pos.current), 1);
      if (pill.current) pill.current.style.transform = `translateX(${pos.current * 100}%) scale(${1 + lag * 0.16},${1 - lag * 0.08})`;
      if (pos.current !== target) id = requestAnimationFrame(tick);
    };
    tick(last);
    if (pos.current === target && pill.current) pill.current.style.transform = `translateX(${target * 100}%)`;
    return () => cancelAnimationFrame(id);
  }, [target]);
  const at = (e: PointerEvent<HTMLElement>) => Math.max(0, Math.min(tabs.length - 1, i + (e.clientX - start.current!.x) / ((e.currentTarget.clientWidth - 8) / tabs.length)));
  const end = () => { start.current = null; setDrag(null); };
  return <nav aria-label="Main"
    onPointerDown={e => { if (i >= 0) start.current = { x: e.clientX, moved: false }; }}
    onPointerMove={e => { const s = start.current; if (!s || !e.buttons || (!s.moved && Math.abs(e.clientX - s.x) < 8)) return; if (!s.moved) e.currentTarget.setPointerCapture(e.pointerId); s.moved = true; setDrag(at(e)); }}
    onPointerUp={e => { if (start.current?.moved) go(tabs[Math.round(at(e))][0]); end(); }} onPointerCancel={end}>
    {i >= 0 && <span className="pill" ref={pill} />}
    {tabs.map(([to, label, Icon], n) => <Link key={to} to={to} draggable={false} aria-current={n === i ? "page" : undefined} onClick={() => { if (n === i) scrollTo({ top: 0, behavior: "smooth" }); else navigator.vibrate?.(8); }}><Icon size={26} />{label}</Link>)}
  </nav>;
}
const Card = ({ a }: { a: Anime }) => <Link className="card" to={`/anime/${a.id}`}><div className="art" style={art(a)} /><b>{a.title}</b><small>{[a.genres[0], a.year].filter(Boolean).join(", ")}</small></Link>;
const PlayLink = ({ a }: { a: Anime }) => a.episodes > 0
  ? <Link className="btn" to={`/watch/${a.id}/1`} aria-label={`Play ${a.title}, episode 1`}><Play size={17} />Play</Link>
  : null;
const Grid = ({ items, empty }: { items: Anime[]; empty: string }) => items.length ? <div className="grid">{items.map(a => <Card key={a.id} a={a} />)}</div> : <p className="empty">{empty}</p>;
const Shelf = ({ title, items }: { title: string; items: Anime[] }) => <section><h2>{title}</h2><div className="shelf">{items.map(a => <Card key={a.id} a={a} />)}</div></section>;
const Save = ({ id, saved, toggle }: List & { id: string }) => <button className="btn soft" aria-pressed={saved.includes(id)} onClick={() => toggle(id)}>{saved.includes(id) ? <Check size={18} /> : <Plus size={18} />}{saved.includes(id) ? "In my list" : "Add to list"}</button>;

function Home(list: List) {
  const now = new Date();
  const r = useAniList<Pages>(HOME, { season: ["WINTER", "SPRING", "SUMMER", "FALL"][Math.floor(now.getMonth() / 3)], year: now.getFullYear() });
  if (!r.data) return <><header><h1>ReelNeko</h1></header><Status {...r} /></>;
  const [trending, season, top] = [r.data.trending, r.data.season, r.data.top].map(p => p.media.map(toAnime));
  const f = trending[0];
  return <>
    <header><h1>ReelNeko</h1></header>
    {f && <div className="hero art" style={art(f)}><h2>{f.title}</h2><p>{f.genres.slice(0, 2).join(", ")}</p><div className="row"><PlayLink a={f} /><Link className="btn soft" to={`/anime/${f.id}`}>Details</Link><Save id={f.id} {...list} /></div></div>}
    <Shelf title="Trending now" items={trending.slice(1)} />
    <Shelf title="Popular this season" items={season} />
    <Shelf title="Top rated" items={top} />
  </>;
}
function Browse() {
  const [q, setQ] = useState(""), [genre, setGenre] = useState("All"), [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 400); return () => clearTimeout(t); }, [q]);
  const r = useAniList<Pages>(SEARCH, { q: term || undefined, genre: genre === "All" ? undefined : genre, sort: term ? "SEARCH_MATCH" : "POPULARITY_DESC" });
  return <>
    <header><h1>Search</h1><button className="round" aria-label="Filter by genre" onClick={() => setOpen(true)}><SlidersHorizontal size={20} /></button></header>
    <input type="search" aria-label="Search titles" placeholder="Search titles" value={q} onChange={e => setQ(e.target.value)} />
    {genre !== "All" && <h2>{genre}</h2>}
    {r.data ? <Grid items={r.data.results.media.map(toAnime)} empty="No titles match. Try another name or genre." /> : <Status {...r} />}
    {open && <dialog ref={d => { if (d && !d.open) d.showModal(); }} onClose={() => setOpen(false)} onClick={() => setOpen(false)}><div className="sheet"><h2>Genre</h2>{GENRES.map(g => <button key={g} className="item" onClick={() => setGenre(g)}>{g}{g === genre && <Check size={18} />}</button>)}</div></dialog>}
  </>;
}
function Back() { const go = useNavigate(); return <button className="round back" aria-label="Back" onClick={() => go(-1)}><ChevronLeft /></button>; }
// Layout and press-and-hold "watched" follow MeguPhone AnimeDetailPage.kt (GPL-3.0).
function Episode({ a, n, saved, toggle }: List & { a: Anime; n: number }) {
  const key = a.id + ":" + n, watched = saved.includes(key);
  return <div className={"episode " + (watched ? "seen" : "")}>
    <Link className="episode-link" to={"/watch/" + a.id + "/" + n} aria-label={"Play episode " + n + " of " + a.title}>
      <div className="art" style={art(a)} />
      <b>Episode {n}</b>
    </Link>
    <button type="button" className="episode-toggle" aria-pressed={watched}
      aria-label={watched ? "Mark episode " + n + " unwatched" : "Mark episode " + n + " watched"}
      onClick={() => toggle(key)}>
      {watched ? <Check size={16} /> : "Mark watched"}
    </button>
  </div>;
}
function Detail(list: List) {
  const { id = "" } = useParams(), { a, error, retry } = useTitle(id), [more, setMore] = useState(false), [from, setFrom] = useState(0);
  if (!a) return <><Back /><Status error={error} retry={retry} /></>;
  return <>
    <div className="backdrop art" style={art(a)}><Back /><h1>{a.title}</h1><p>{[a.year, a.episodes && `${a.episodes} episodes`, a.score && `★ ${(a.score / 10).toFixed(1)}`].filter(Boolean).join(", ")}</p></div>
    <div className="row"><PlayLink a={a} /><Save id={a.id} {...list} /></div>
    <p className="genre">{a.genres.join(", ")}</p>
    <button className={more ? "about open" : "about"} aria-expanded={more} onClick={() => setMore(!more)}>{a.about}</button>
    <h2>Episodes</h2>
    {a.episodes > 50 && <div className="ranges">{Array.from({ length: Math.ceil(a.episodes / 50) }, (_, i) => <button key={i} className="btn soft" aria-pressed={i * 50 === from} onClick={() => setFrom(i * 50)}>{i * 50 + 1}–{Math.min(a.episodes, (i + 1) * 50)}</button>)}</div>}
    {a.episodes ? <div className="episodes">{Array.from({ length: Math.min(50, a.episodes - from) }, (_, n) => <Episode key={from + n} a={a} n={from + n + 1} {...list} />)}</div> : <p>No episodes out yet.</p>}
  </>;
}
function Watch() {
  const { animeId = "", episode = "1" } = useParams();
  const ep = Number(episode), validEpisode = Number.isInteger(ep) && ep > 0;
  const go = useNavigate(), videoRef = useRef<HTMLVideoElement>(null);
  const { a, error: titleError } = useTitle(animeId);
  const [audio, setAudio] = useState<"sub" | "dub">("sub");
  const [sources, setSources] = useState<ResolvedStream[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [autoplay, setAutoplay] = useState(() => localStorage.getItem("reelneko:autoplay") !== "false");
  const [autonext, setAutonext] = useState(() => localStorage.getItem("reelneko:autonext") !== "false");
  const [liked, setLiked] = useState(() => localStorage.getItem("reelneko:liked:" + animeId + ":" + ep) === "true");
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("Playback keeps buffering");
  const [reportText, setReportText] = useState("");
  const [reportStatus, setReportStatus] = useState("");
  const [watchTogetherOpen, setWatchTogetherOpen] = useState(false);
  const active = sources[activeIndex];

  useEffect(() => {
    let live = true;
    setLoading(true); setError(""); setSources([]); setActiveIndex(0);
    if (!validEpisode) { setLoading(false); setError("That episode number is invalid."); return; }
    // AniList is queried with isAdult:false. Do not resolve streams until the
    // title is confirmed as available in the general-audience catalogue.
    if (!a) {
      if (titleError) {
        setLoading(false);
        setError("This title is unavailable or not included in the general-audience catalogue.");
      }
      return;
    }
    resolveEpisodeStream(animeId, ep, audio)
      .then(found => { if (live) { setSources(found); setActiveIndex(0); setLoading(false); } })
      .catch((err: Error) => { if (live) { setError(err.message || "No playable source was found."); setLoading(false); } });
    return () => { live = false; };
  }, [animeId, ep, audio, retry, validEpisode, a, titleError]);

  const proxiedUrlFor = (source: ResolvedStream) => {
    const params = new URLSearchParams({ url: source.url, referer: source.referer });
    if (source.origin) params.set("origin", source.origin);
    if (source.playlistKey) params.set("playlist_key", source.playlistKey);
    if (source.flixCloud) params.set("flix", "1");
    return "/api/proxy?" + params.toString();
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !active) return;
    let hls: Hls | undefined, failed = false;
    const proxiedUrl = proxiedUrlFor(active);
    const fail = (reason: string) => {
      if (failed) return;
      failed = true;
      if (activeIndex + 1 < sources.length) setActiveIndex(index => index + 1);
      else { setError("Playback failed: " + reason); setLoading(false); }
    };
    const onNativeError = () => fail("the selected source could not be loaded.");
    video.addEventListener("error", onNativeError);
    setLoading(true); setError("");
    if ((active.type === "hls" || active.url.toLowerCase().includes(".m3u8")) && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, lowLatencyMode: false });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        hls?.destroy();
        fail(data.response?.code ? "the source returned HTTP " + data.response.code + "." : "the stream is unavailable (" + data.details + ").");
      });
      hls.loadSource(proxiedUrl);
      hls.attachMedia(video);
    } else {
      video.src = proxiedUrl;
      video.load();
    }
    return () => {
      video.removeEventListener("error", onNativeError);
      hls?.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [active, activeIndex, sources]);

  const updateAutoplay = () => {
    const next = !autoplay;
    setAutoplay(next);
    localStorage.setItem("reelneko:autoplay", String(next));
    if (next) void videoRef.current?.play().catch(() => {});
  };
  const updateAutonext = () => {
    const next = !autonext;
    setAutonext(next);
    localStorage.setItem("reelneko:autonext", String(next));
  };
  const updateLiked = () => {
    const next = !liked;
    setLiked(next);
    localStorage.setItem("reelneko:liked:" + animeId + ":" + ep, String(next));
  };
  const onCanPlay = () => {
    setLoading(false);
    if (autoplay) void videoRef.current?.play().catch(() => {});
  };
  const onEnded = () => {
    if (autonext && a?.episodes && ep < a.episodes) go("/watch/" + animeId + "/" + (ep + 1));
  };
  const downloadUrl = active?.type === "mp4" ? proxiedUrlFor(active) : "";
  const downloadName = (a?.title ?? "reelneko").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-episode-" + ep + ".mp4";
  const createReport = () => {
    const details = [
      "ReelNeko playback report",
      "Title: " + (a?.title ?? animeId),
      "Episode: " + ep,
      "Audio: " + audio.toUpperCase(),
      "Source: " + (active?.provider ?? "No source selected"),
      "Quality: " + (active?.quality ?? "Unknown"),
      "Issue: " + reportReason,
      "Error: " + (error || "No player error recorded"),
      "Page: " + window.location.href
    ].join("\n");
    setReportText(details);
    setReportStatus("Report details are ready. Copy them and send them through the site's support channel.");
  };
  const copyReport = async () => {
    if (!reportText) return;
    try {
      await navigator.clipboard.writeText(reportText);
      setReportStatus("Copied. Send the report details through the site's support channel.");
    } catch {
      setReportStatus("Clipboard access is unavailable here. Select and copy the report text below.");
    }
  };

  const episodeChoices = [ep - 1, ep, ep + 1].filter(n => n >= 1 && (!a?.episodes || n <= a.episodes));

  return <div className="watch-page">
    <div className="watch-notice" role="note">
      <Bell size={15} aria-hidden="true" />
      <span>Having trouble? Report the current source before switching servers.</span>
    </div>

    <div className="watch-topbar">
      <Back />
      <div className="watch-brand">
        <span className="watch-brand-mark" aria-hidden="true">R</span>
        <span><b>ReelNeko</b><small>ANIME PLAYER</small></span>
      </div>
      <Link to="/search" className="watch-search" aria-label="Search anime"><Search size={19} /></Link>
    </div>

    <header className="watch-heading">
      <div><h1>{a?.title ?? "ReelNeko"}</h1><p>{validEpisode ? "Episode " + ep : "Invalid episode"}</p></div>
      <span className="watch-live-dot" title={active ? "Source selected" : "Waiting for source"} />
    </header>

    <section className="player-shell" aria-label="Episode video player">
      <div className="player-wrap">
        <video ref={videoRef} controls playsInline autoPlay={autoplay}
          onPlaying={() => setLoading(false)} onCanPlay={onCanPlay} onEnded={onEnded} />
        {loading && <div className="player-loading" role="status"><span className="player-spinner" /><b>Finding a playable source…</b><small>This can take a moment.</small></div>}
        {!loading && error && <div className="player-error" role="alert"><b>Playback unavailable</b><span>{error}</span><button className="watch-retry" onClick={() => setRetry(value => value + 1)}>Try again</button></div>}
      </div>
    </section>

    <div className="watch-controls" role="toolbar" aria-label="Playback preferences">
      <button className={autoplay ? "watch-ctrl active" : "watch-ctrl"} aria-pressed={autoplay} onClick={updateAutoplay}><Play size={15} />Autoplay</button>
      <button className={autonext ? "watch-ctrl active" : "watch-ctrl"} aria-pressed={autonext} onClick={updateAutonext}><SkipForward size={15} />Autonext</button>
      <button className="watch-ctrl unavailable" disabled title="The current stream API does not provide intro or outro timestamps."><ListVideo size={15} />Autoskip</button>
      <span className="watch-control-divider" />
      <button className={liked ? "watch-ctrl icon liked" : "watch-ctrl icon"} aria-label={liked ? "Unlike episode" : "Like episode"} aria-pressed={liked} onClick={updateLiked}><Heart size={17} /></button>
      <button className="watch-ctrl icon" aria-label="Watch together information" onClick={() => setWatchTogetherOpen(true)}><Users size={17} /></button>
    </div>

    <section className="watch-card" aria-label="Episode details">
      <div className="watch-card-head">
        <div><span className="watch-eyebrow">NOW PLAYING</span><h2>{a?.title ?? "Episode details"}</h2><p>Episode {validEpisode ? ep : "—"}</p></div>
        <span className="watch-source-indicator">{active ? "SOURCE READY" : loading ? "CONNECTING" : "OFFLINE"}</span>
      </div>
      <div className="watch-tags">
        <span><Volume2 size={13} />{audio.toUpperCase()}</span>
        <span><Server size={13} />{sources.length} available source{sources.length === 1 ? "" : "s"}</span>
        {active?.quality && <span>{active.quality}</span>}
      </div>

      <div className="watch-selectors">
        <label className="watch-field"><span>Audio</span>
          <select value={audio} onChange={e => setAudio(e.target.value as "sub" | "dub")}>
            <option value="sub">Sub</option><option value="dub">Dub</option>
          </select>
        </label>
        <label className="watch-field"><span>Server</span>
          <select value={String(activeIndex)} disabled={!sources.length} onChange={e => { setActiveIndex(Number(e.target.value)); setError(""); }}>
            {sources.length ? sources.map((source, index) => <option key={source.url} value={String(index)}>{source.provider}{source.quality ? " · " + source.quality : ""}</option>) : <option value="0">No source available</option>}
          </select>
        </label>
      </div>

      <div className="watch-actions">
        <button className="watch-action" onClick={() => { setReportOpen(true); setReportText(""); setReportStatus(""); }}><Flag size={15} />Report</button>
        {downloadUrl
          ? <a className="watch-action download" href={downloadUrl} download={downloadName}><Download size={15} />Download MP4</a>
          : <button className="watch-action download disabled" disabled title="The current source is HLS or no playable source is selected."><Download size={15} />MP4 download only</button>}
      </div>
      {!downloadUrl && <p className="watch-hint">Offline download is only available for direct MP4 sources. HLS playlist downloads are not supported by this app yet.</p>}
    </section>

    <section className="watch-episodes" aria-label="Episode navigation">
      <div className="watch-section-head"><span>EPISODES</span><div>
        <button aria-label="Previous episode" disabled={!validEpisode || ep <= 1} onClick={() => go("/watch/" + animeId + "/" + (ep - 1))}><ChevronLeft size={17} /></button>
        <button aria-label="Next episode" disabled={!validEpisode || !!(a?.episodes && ep >= a.episodes)} onClick={() => go("/watch/" + animeId + "/" + (ep + 1))}><ChevronRight size={17} /></button>
      </div></div>
      <div className="watch-episode-strip">
        {episodeChoices.map(n => <button key={n} className={n === ep ? "watch-episode-chip current" : "watch-episode-chip"} aria-current={n === ep ? "step" : undefined} onClick={() => go("/watch/" + animeId + "/" + n)}>Episode {n}</button>)}
      </div>
    </section>

    {reportOpen && <div className="watch-modal-backdrop" onClick={() => setReportOpen(false)}>
      <section className="watch-modal" role="dialog" aria-modal="true" aria-labelledby="report-title" onClick={e => e.stopPropagation()}>
        <button className="watch-modal-close" aria-label="Close report" onClick={() => setReportOpen(false)}><X size={18} /></button>
        <h2 id="report-title">Report playback issue</h2>
        <p>Choose the problem. ReelNeko will prepare diagnostic details; this build does not have a report-submission endpoint.</p>
        <label className="watch-field"><span>Problem</span><select value={reportReason} onChange={e => setReportReason(e.target.value)}>
          <option>Playback keeps buffering</option><option>Video does not start</option><option>Audio is missing</option><option>Subtitles are missing or incorrect</option><option>Wrong episode or language</option><option>Other playback issue</option>
        </select></label>
        <button className="watch-action download" onClick={createReport}><Flag size={15} />Prepare report details</button>
        {reportText && <><textarea className="watch-report-text" readOnly value={reportText} rows={7} aria-label="Generated report details" /><button className="watch-action" onClick={() => void copyReport()}><Copy size={15} />Copy report details</button></>}
        <p className="watch-hint" aria-live="polite">{reportStatus}</p>
      </section>
    </div>}

    {watchTogetherOpen && <div className="watch-modal-backdrop" onClick={() => setWatchTogetherOpen(false)}>
      <section className="watch-modal" role="dialog" aria-modal="true" aria-labelledby="together-title" onClick={e => e.stopPropagation()}>
        <button className="watch-modal-close" aria-label="Close" onClick={() => setWatchTogetherOpen(false)}><X size={18} /></button>
        <h2 id="together-title">Watch together</h2>
        <p>Watch-party rooms, accounts and synchronized playback are not connected to ReelNeko yet.</p>
        <button className="watch-action" onClick={() => setWatchTogetherOpen(false)}>Got it</button>
      </section>
    </div>}
  </div>;
}
function Prefs() {
  const root = document.documentElement;
  const [theme, setTheme] = useState(root.dataset.theme ?? "dark"), [accent, setAccent] = useState(root.style.getPropertyValue("--accent") || "#ff5c8a");
  const dark = theme === "dark";
  return <><header><h1>Settings</h1></header>
    <h2>Appearance</h2><div className="group">
      <div className="li">Dark mode<button role="switch" aria-label="Dark mode" aria-checked={dark} className="switch" onClick={() => { const t = dark ? "light" : "dark"; root.dataset.theme = t; setTheme(t); }} /></div>
      <div className="li">Accent colour<span className="dots">{[["Pink", "#ff5c8a"], ["Red", "#fa2d48"], ["Violet", "#8b6cff"]].map(([name, c]) => <button key={c} aria-label={name} aria-pressed={c === accent} style={{ background: c }} onClick={() => { root.style.setProperty("--accent", c); setAccent(c); }} />)}</span></div>
    </div>
    <h2>About</h2><div className="group"><a className="li" href="https://anilist.co">Anime data from AniList<ChevronRight size={18} /></a><a className="li" href="https://github.com/Freayan/reelneko">Source code (GPL-3.0)<ChevronRight size={18} /></a></div></>;
}
function App() {
  const [saved, setSaved] = useState<string[]>([]);
  const list: List = { saved, toggle: id => setSaved(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]) };
  const { pathname } = useLocation();
  useEffect(() => {
    const onScroll = () => document.documentElement.classList.toggle("scrolled", scrollY > 4);
    onScroll(); addEventListener("scroll", onScroll, { passive: true });
    return () => removeEventListener("scroll", onScroll);
  }, [pathname]);
  return <><main key={pathname}><Routes>
    <Route path="/" element={<Home {...list} />} />
    <Route path="/search" element={<Browse />} />
    <Route path="/anime/:id" element={<Detail {...list} />} />
    <Route path="/watch/:animeId/:episode" element={<Watch />} />
    <Route path="/watchlist" element={<><header><h1>My list</h1></header><Grid items={saved.flatMap(id => seen.get(id) ?? [])} empty="Nothing saved yet. Add a title from its page." /></>} />
    <Route path="/settings" element={<Prefs />} />
    <Route path="*" element={<p className="empty">Page not found.</p>} />
  </Routes></main><Nav /></>;
}
createRoot(document.getElementById("root")!).render(<HashRouter><App /></HashRouter>);
