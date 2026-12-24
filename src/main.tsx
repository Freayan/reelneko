import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, Link, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { Bookmark, Check, ChevronLeft, House, RotateCcw, RotateCw, ChevronRight, Pause, Play, Plus, Search, Settings, SlidersHorizontal } from "lucide-react";
import { anime, type Anime } from "./data";
import "./styles.css";

type List = { saved: string[]; toggle: (id: string) => void };
const tabs = [["/", "Home", House], ["/search", "Search", Search], ["/watchlist", "My list", Bookmark], ["/settings", "Settings", Settings]] as const;
const hue = (a: Anime) => ({ "--h": a.hue }) as CSSProperties;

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
  if (pathname.startsWith("/watch")) return null;
  return <nav aria-label="Main"
    onPointerDown={e => { if (i >= 0) start.current = { x: e.clientX, moved: false }; }}
    onPointerMove={e => { const s = start.current; if (!s || !e.buttons || (!s.moved && Math.abs(e.clientX - s.x) < 8)) return; if (!s.moved) e.currentTarget.setPointerCapture(e.pointerId); s.moved = true; setDrag(at(e)); }}
    onPointerUp={e => { if (start.current?.moved) go(tabs[Math.round(at(e))][0]); end(); }} onPointerCancel={end}>
    {i >= 0 && <span className="pill" ref={pill} />}
    {tabs.map(([to, label, Icon], n) => <Link key={to} to={to} draggable={false} aria-current={n === i ? "page" : undefined} onClick={() => { if (n === i) scrollTo({ top: 0, behavior: "smooth" }); else navigator.vibrate?.(8); }}><Icon size={26} />{label}</Link>)}
  </nav>;
}
const Card = ({ a }: { a: Anime }) => <Link className="card" to={`/anime/${a.id}`}><div className="art" style={hue(a)} /><b>{a.title}</b><small>{a.genre}, {a.year}</small></Link>;
const Grid = ({ items, empty }: { items: Anime[]; empty: string }) => items.length ? <div className="grid">{items.map(a => <Card key={a.id} a={a} />)}</div> : <p className="empty">{empty}</p>;
const Shelf = ({ title, items }: { title: string; items: Anime[] }) => <section><h2>{title}</h2><div className="shelf">{items.map(a => <Card key={a.id} a={a} />)}</div></section>;
const Save = ({ id, saved, toggle }: List & { id: string }) => <button className="btn soft" aria-pressed={saved.includes(id)} onClick={() => toggle(id)}>{saved.includes(id) ? <Check size={18} /> : <Plus size={18} />}{saved.includes(id) ? "In my list" : "Add to list"}</button>;

function Home(list: List) {
  const f = anime[0];
  return <>
    <header><h1>ReelNeko</h1></header>
    <div className="hero art" style={hue(f)}><h2>{f.title}</h2><p>{f.genre}, {f.episodes} episodes</p><div className="row"><Link className="btn" to={`/watch/${f.id}/1`}><Play size={18} />Play</Link><Save id={f.id} {...list} /></div></div>
    <Shelf title="Trending now" items={anime.slice(1)} />
    <Shelf title="New this season" items={anime.filter(a => a.year === 2026)} />
  </>;
}
function Browse() {
  const [q, setQ] = useState(""), [genre, setGenre] = useState("All"), [open, setOpen] = useState(false);
  const items = anime.filter(a => (genre === "All" || a.genre === genre) && a.title.toLowerCase().includes(q.trim().toLowerCase()));
  return <>
    <header><h1>Search</h1><button className="round" aria-label="Filter by genre" onClick={() => setOpen(true)}><SlidersHorizontal size={20} /></button></header>
    <input type="search" aria-label="Search titles" placeholder="Search titles" value={q} onChange={e => setQ(e.target.value)} />
    {genre !== "All" && <h2>{genre}</h2>}
    <Grid items={items} empty="No titles match. Try another name or genre." />
    {open && <dialog ref={d => { if (d && !d.open) d.showModal(); }} onClose={() => setOpen(false)} onClick={() => setOpen(false)}><div className="sheet"><h2>Genre</h2>{["All", ...new Set(anime.map(a => a.genre))].map(g => <button key={g} className="item" onClick={() => setGenre(g)}>{g}{g === genre && <Check size={18} />}</button>)}</div></dialog>}
  </>;
}
function Back() { const go = useNavigate(); return <button className="round back" aria-label="Back" onClick={() => go(-1)}><ChevronLeft /></button>; }
// Layout and press-and-hold "watched" follow MeguPhone AnimeDetailPage.kt (GPL-3.0).
function Episode({ a, n, saved, toggle }: List & { a: Anime; n: number }) {
  const key = `${a.id}:${n}`, timer = useRef(0), held = useRef(false), stop = () => clearTimeout(timer.current);
  return <Link to={`/watch/${a.id}/${n}`} className={saved.includes(key) ? "seen" : ""} draggable={false}
    onPointerDown={() => { held.current = false; timer.current = window.setTimeout(() => { held.current = true; toggle(key); }, 500); }}
    onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={e => e.preventDefault()}
    onClick={e => { if (held.current) e.preventDefault(); }}><div className="art" style={hue(a)} /><b>Episode {n}</b>{saved.includes(key) && <Check size={16} aria-label="Watched" />}</Link>;
}
function Detail(list: List) {
  const { id } = useParams(), a = anime.find(x => x.id === id);
  if (!a) return <p className="empty">Title not found.</p>;
  return <>
    <div className="backdrop art" style={hue(a)}><Back /><h1>{a.title}</h1><p>{a.genre}, {a.year}, {a.episodes} episodes</p></div>
    <div className="row"><Link className="btn" to={`/watch/${a.id}/1`}><Play size={18} />Play</Link><Save id={a.id} {...list} /></div>
    <p className="about">Placeholder synopsis.</p>
    <h2>Episodes</h2>
    <div className="episodes">{Array.from({ length: a.episodes }, (_, n) => <Episode key={n} a={a} n={n + 1} {...list} />)}</div>
  </>;
}
function Watch() {
  const { id, ep } = useParams(), a = anime.find(x => x.id === id) ?? anime[0];
  const [playing, setPlaying] = useState(false), [at, setAt] = useState(0), len = 1440;
  const time = (t: number) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  const skip = (d: number) => setAt(t => Math.max(0, Math.min(len, t + d)));
  return <>
    <Back />
    <div className="player art" style={hue(a)}>
      <span className="badge">Preview</span>
      <div className="controls">
        <button className="round" aria-label="Back 10 seconds" onClick={() => skip(-10)}><RotateCcw size={20} /></button>
        <button className="round big" aria-label={playing ? "Pause" : "Play"} onClick={() => setPlaying(!playing)}>{playing ? <Pause /> : <Play />}</button>
        <button className="round" aria-label="Forward 10 seconds" onClick={() => skip(10)}><RotateCw size={20} /></button>
      </div>
      <div className="seek"><span>{time(at)}</span><input type="range" aria-label="Seek" max={len} value={at} style={{ "--p": `${at / len * 100}%` } as CSSProperties} onChange={e => setAt(+e.target.value)} /><span>{time(len)}</span></div>
    </div>
    <h2>{a.title}, episode {ep}</h2>
    {Number(ep) < a.episodes && <Link className="btn soft" to={`/watch/${a.id}/${Number(ep) + 1}`}>Next episode</Link>}
  </>;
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
    <h2>About</h2><div className="group"><a className="li" href="https://github.com/Freayan/reelneko">Source code (GPL-3.0)<ChevronRight size={18} /></a></div></>;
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
    <Route path="/watch/:id/:ep" element={<Watch />} />
    <Route path="/watchlist" element={<><header><h1>My list</h1></header><Grid items={anime.filter(a => saved.includes(a.id))} empty="Nothing saved yet. Add a title from its page." /></>} />
    <Route path="/settings" element={<Prefs />} />
    <Route path="*" element={<p className="empty">Page not found.</p>} />
  </Routes></main><Nav /></>;
}
createRoot(document.getElementById("root")!).render(<HashRouter><App /></HashRouter>);
