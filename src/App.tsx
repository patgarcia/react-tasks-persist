import { FormEvent, PointerEvent as RPointer, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import { Item, List, State, isAhead, merge, newId, newList, onOtherTab, read, write } from "./store";
import { Online, Payload, isSecret, newSecret } from "./online";
import { Pile, glyphsOf } from "./pile";

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const night = matchMedia("(prefers-color-scheme: dark)");
const INKS = { day: ["#1a2bd8", "#e8251f", "#ffffff", "#0d1763"], night: ["#fbd93b", "#ff5a4d", "#ffffff", "#6d8bff"] };
const inkOf = (id: string) => (([...id].reduce((n, c) => Math.imul(n ^ c.charCodeAt(0), 16777619), 2166136261) >>> 13) % 4);

const shared = (l: List) => ({ title: l.title, titleT: l.titleT, items: l.items });
const secretInUrl = () => { const s = location.hash.slice(1); return isSecret(s) ? s : ""; };

const openSecret = (state: State, secret: string): State => {
  const known = Object.values(state.lists).find((l) => l.secret === secret);
  if (known) return { ...state, current: known.id };
  const l = newList({ secret });
  return { current: l.id, lists: { ...state.lists, [l.id]: l } };
};
const start = () => { const s = read(), secret = secretInUrl(); return secret ? openSecret(s, secret) : s; };

export default function App() {
  const [state, setState] = useState<State>(start);
  const list = state.lists[state.current];
  const [places, setPlaces] = useState({ places: 0, asked: 0, total: 6 });
  const [showDone, setShowDone] = useState(calm.matches);
  const [arriving, setArriving] = useState<string[]>([]);
  const [say, setSay] = useState(""), [notice, setNotice] = useState("");
  const [safe, setSafe] = useState(true);
  const [draft, setDraft] = useState("");
  const [ready, setReady] = useState(false);

  const now = useRef(state); now.current = state;
  const pile = useRef<Pile | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const online = useRef<Online | null>(null);
  const timer = useRef(0);
  const share = useRef<HTMLDialogElement>(null);
  const lists = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const doneList = useRef<HTMLUListElement>(null);

  const all = useMemo(() => Object.values(list.items).filter((i) => !i.gone).sort((a, b) => a.order - b.order), [list.items]);
  const open = all.filter((i) => !i.done), done = all.filter((i) => i.done);

  // ---- saving ----
  const publishSoon = useCallback((wait: number) => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const l = now.current.lists[now.current.current];
      if (l.secret && (l.titleT || Object.keys(l.items).length)) online.current?.publish(shared(l));
    }, wait);
  }, []);

  const change = useCallback((fn: (l: List) => List, tell = true) => {
    setState((s) => ({ ...s, lists: { ...s.lists, [s.current]: fn(s.lists[s.current]) } }));
    if (tell) publishSoon(500);
  }, [publishSoon]);

  const edit = useCallback((id: string, bits: Partial<Item>) => change((l) => {
    const was = l.items[id];
    return was ? { ...l, items: { ...l.items, [id]: { ...was, ...bits, t: Math.max(Date.now(), was.t + 1) } } } : l;
  }), [change]);

  useEffect(() => { setSafe(write(state)); }, [state]);
  useEffect(() => onOtherTab(() => setState((s) => {
    const o = read(), out: State = { current: s.current, lists: { ...o.lists } };
    const mine = s.lists[s.current], theirs = o.lists[s.current];
    out.lists[s.current] = theirs ? { ...merge(mine, theirs), secret: theirs.secret } : mine;
    return out;
  })), []);
  useEffect(() => {
    const go = () => { const s = secretInUrl(); if (s) setState((st) => openSecret(st, s)); };
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []);

  // ---- online ----
  const { secret } = list;
  useEffect(() => {
    history.replaceState(null, "", secret ? `#${secret}` : location.pathname + location.search);
    setPlaces({ places: 0, asked: 0, total: 6 });
    if (!secret) return;
    const heard = (p: Payload) => {
      if ("off" in p) {
        setNotice("This list was taken offline. Anything you see here is only in this browser now.");
        return change((l) => ({ ...l, secret: undefined }), false);
      }
      const mine = now.current.lists[now.current.current];
      if (mine.secret !== secret) return;
      const both = merge(mine, p);
      if (both !== mine) change((l) => merge(l, p), false);
      if (isAhead(both, p)) publishSoon(400 + Math.random() * 1200);
    };
    const o = new Online(secret, heard, setPlaces);
    online.current = o;
    publishSoon(50);
    return () => { o.close(); if (online.current === o) online.current = null; };
  }, [secret, change, publishSoon]);

  const goOnline = () => {
    setNotice("");
    if (!secret) change((l) => ({ ...l, secret: newSecret() }), false);
    navigator.storage?.persist?.();
    share.current?.showModal();
  };
  const goOffline = async () => {
    await online.current?.publish({ off: true });
    share.current?.close();
    setTimeout(() => change((l) => ({ ...l, secret: undefined }), false), 700);
    setNotice("Taken offline. The list is only in this browser now.");
  };

  // ---- the heap ----
  useEffect(() => {
    if (calm.matches || !canvas.current) return;
    const p = new Pile(canvas.current);
    pile.current = p;
    const paint = () => { p.colors = night.matches ? INKS.night : INKS.day; p.resize(); };
    paint();
    addEventListener("resize", p.resize); night.addEventListener("change", paint);
    let live = true;
    document.fonts.load("800 40px Anybody").finally(() => { if (live) setReady(true); });
    return () => { live = false; p.stop(); removeEventListener("resize", p.resize); night.removeEventListener("change", paint); pile.current = null; };
  }, []);
  useEffect(() => { pile.current?.settle(); });
  useEffect(() => {
    if (ready) pile.current?.match(done.map((d) => ({ id: d.id, text: d.text, color: inkOf(d.id) })));
  }, [ready, done.map((d) => d.id).join(), list.id]);

  const finish = (item: Item, el: HTMLElement, hit?: number) => {
    const glyphs = glyphsOf(el), box = el.getBoundingClientRect();
    pile.current?.drop(item.id, glyphs, parseFloat(getComputedStyle(el).fontSize), inkOf(item.id), hit ?? box.x + box.width / 2);
    edit(item.id, { done: true });
    setSay(`Done: ${item.text}`);
    if (open.length === 1) setTimeout(() => pile.current?.party(), 900);
  };
  const putBack = (item: Item) => {
    if (pile.current?.has(item.id)) setArriving((a) => [...a, item.id]);
    edit(item.id, { done: false });
    setSay(`Back on the list: ${item.text}`);
  };
  const landed = useCallback((id: string) => setArriving((a) => a.filter((x) => x !== id)), []);

  // Tell a click on the heap from a throw
  const grab = useRef<{ id: string; x: number; y: number; at: number } | null>(null);
  const down = (e: RPointer) => {
    const id = pile.current?.grab(e.clientX, e.clientY);
    if (!id) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = { id, x: e.clientX, y: e.clientY, at: performance.now() };
  };
  const up = (e: RPointer) => {
    pile.current?.letGo();
    const g = grab.current; grab.current = null;
    if (!g || Math.hypot(e.clientX - g.x, e.clientY - g.y) > 6 || performance.now() - g.at > 350) return;
    const item = list.items[g.id];
    if (item) putBack(item);
  };

  // ---- adding ----
  const add = (text: string) => {
    const lines = text.split("\n").map((s) => s.replace(/^\s*(?:[-*•]|\d+[.)]|\[[ x]?\])\s+/i, "").trim().slice(0, 500)).filter(Boolean);
    if (!lines.length) return;
    const top = Math.min(0, ...all.map((i) => i.order)), t = Date.now();
    change((l) => {
      const items = { ...l.items };
      lines.forEach((line, i) => { const id = newId(); items[id] = { id, text: line, done: false, order: top - lines.length + i, t }; });
      return { ...l, items };
    });
    setDraft("");
    setSay("");
  };
  const submit = (e: FormEvent) => { e.preventDefault(); add(draft); };

  const move = (id: string, to: number) => {
    const rest = open.filter((i) => i.id !== id), at = Math.max(0, Math.min(rest.length, to));
    const a = rest[at - 1]?.order, b = rest[at]?.order;
    edit(id, { order: a === undefined ? (b ?? 1) - 1 : b === undefined ? a + 1 : (a + b) / 2 });
  };

  // Fewer things to do, bigger letters
  const longest = Math.max(8, ...open.map((i) => i.text.length));
  const scale = open.length <= 3 ? 1 : open.length <= 5 ? 0.72 : open.length <= 8 ? 0.52 : open.length <= 14 ? 0.38 : 0.3;
  const size = `clamp(1.35rem, calc(${(scale * Math.min(1, 26 / longest) ** 0.6).toFixed(3)} * min(8.2vw, 13svh)), 6rem)`;

  const link = secret ? `${location.origin}${location.pathname}#${secret}` : "";
  const code = useMemo(() => {
    if (!link) return "";
    const q = qrcode(0, "M"); q.addData(link); q.make();
    const n = q.getModuleCount(); let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return JSON.stringify({ n, d });
  }, [link]);
  const qr = code ? (JSON.parse(code) as { n: number; d: string }) : null;
  const [copied, setCopied] = useState(false);
  const [arm, setArm] = useState("");

  const saved = !safe ? "This browser won't let the page save. Take the list online to keep it."
    : !secret ? "Saved in this browser"
    : places.places ? `Saved here and on ${places.places} ${places.places === 1 ? "server" : "servers"}`
    : "Saved here, connecting";
  const looking = !!secret && !all.length && !list.titleT;

  return (
    <div className={`page${done.length && !calm.matches ? " heaped" : ""}`} style={{ "--size": size } as React.CSSProperties}>
      <canvas ref={canvas} aria-hidden="true" />
      <header>
        <h1>
          <input className="title" value={list.title} placeholder="Checklist" aria-label="List name" maxLength={80}
            onChange={(e) => { const title = e.target.value; change((l) => ({ ...l, title, titleT: Date.now() })); }} />
        </h1>
        <div className="tools">
          <button type="button" onClick={() => lists.current?.showModal()}>Your lists</button>
          <button type="button" className="solid" onClick={goOnline}>{secret ? "Share this list" : "Take it anywhere"}</button>
        </div>
      </header>

      <form onSubmit={submit}>
        <input ref={field} className="new" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={500} autoFocus
          placeholder={open.length || done.length ? "What else?" : "What needs doing?"} aria-label="New task" enterKeyHint="done"
          onPaste={(e) => { const t = e.clipboardData.getData("text"); if (t.trim().includes("\n")) { e.preventDefault(); add(t); } }} />
        <button className="solid" disabled={!draft.trim()}>Add</button>
      </form>

      <main>
        <Tasks items={open} arriving={arriving} pile={pile} landed={landed} finish={finish} edit={edit} move={move} />
        {!open.length && (
          <p className="empty">{looking ? (places.asked >= 2 ? "Nothing found at this link yet. Add something, or open it on the device it came from." : "Looking for your list…")
            : done.length ? "All done." : "Add something above. When it's done, drag across it to cross it out."}</p>
        )}
        {showDone && done.length > 0 && (
          <ul className="done" aria-label="Done" ref={doneList}>
            {done.map((i) => (
              <li key={i.id}><s>{i.text}</s>
                <button type="button" onClick={() => putBack(i)}>Put back</button>
                <button type="button" onClick={() => edit(i.id, { gone: true })} aria-label={`Delete ${i.text}`}>Delete</button></li>
            ))}
          </ul>
        )}
      </main>

      <div className="heap" onPointerDown={down} onPointerMove={(e) => pile.current?.drag(e.clientX, e.clientY)} onPointerUp={up} onPointerCancel={() => { pile.current?.letGo(); grab.current = null; }} />
      <footer>
        {done.length > 0 && (
          <div className="tools">
            <button type="button" aria-expanded={showDone} onClick={() => { setShowDone(!showDone); if (!showDone) requestAnimationFrame(() => requestAnimationFrame(() => doneList.current?.scrollIntoView({ block: "start", behavior: calm.matches ? "auto" : "smooth" }))); }}>{showDone ? "Hide" : "Show"} {done.length} done</button>
            <button type="button" onClick={() => { const t = Date.now(); change((l) => ({ ...l, items: Object.fromEntries(Object.entries(l.items).map(([k, i]) => [k, i.done && !i.gone ? { ...i, gone: true, t: Math.max(t, i.t + 1) } : i])) })); }}>Sweep up</button>
          </div>
        )}
        <p className="saved" role="status">{notice || saved}</p>
        <a href="https://patricio.work/">Patricio Garcia</a>
      </footer>
      <p className="say" role="status">{say}</p>

      <dialog ref={share} aria-labelledby="share-title" onClick={(e) => e.target === e.currentTarget && share.current?.close()}>
        <div className="sheet">
          <h2 id="share-title">Take it anywhere</h2>
          <p>Point your phone at this, or send the link. Everyone who has it sees the same list and can change it, live.</p>
          {qr && <svg className="qr" viewBox={`-3 -3 ${qr.n + 6} ${qr.n + 6}`} role="img" aria-label="QR code with the link to this list" shapeRendering="crispEdges"><path d={qr.d} /></svg>}
          <input readOnly value={link} aria-label="Link to this list" onFocus={(e) => e.target.select()} />
          <div className="tools">
            <button type="button" className="solid" onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* the link is there to copy by hand */ } }}>{copied ? "Copied" : "Copy link"}</button>
            <button type="button" onClick={goOffline}>Take it offline</button>
            <button type="button" onClick={() => share.current?.close()}>Close</button>
          </div>
          <p className="fine">{places.places ? `On ${places.places} of ${places.total} servers right now.` : "Connecting to the servers."} There's no account and no database behind this. Your list is scrambled in this browser, then copied to free public servers that can't read it. The link is the only key, so bookmark it. A server may forget one day, but any device that has the list puts it back.</p>
        </div>
      </dialog>

      <dialog ref={lists} aria-labelledby="lists-title" onClick={(e) => e.target === e.currentTarget && lists.current?.close()}>
        <div className="sheet">
          <h2 id="lists-title">Your lists</h2>
          <ul className="lists">
            {Object.values(state.lists).map((l) => {
              const left = Object.values(l.items).filter((i) => !i.done && !i.gone).length;
              return (
                <li key={l.id}>
                  <button type="button" aria-current={l.id === list.id} onClick={() => { setState((s) => ({ ...s, current: l.id })); lists.current?.close(); }}>
                    <b>{l.title || "Checklist"}</b><span>{left ? `${left} to do` : "Nothing to do"}{l.secret ? ", online" : ""}</span>
                  </button>
                  {l.id !== list.id && <button type="button" onClick={() => { if (!left || arm === l.id) setState((s) => { const rest = { ...s.lists }; delete rest[l.id]; return { ...s, lists: rest }; }); else setArm(l.id); }}>{arm === l.id ? "Really remove?" : "Remove"}</button>}
                </li>
              );
            })}
          </ul>
          <div className="tools">
            <button type="button" className="solid" onClick={() => { const l = newList(); setState((s) => ({ current: l.id, lists: { ...s.lists, [l.id]: l } })); lists.current?.close(); field.current?.focus(); }}>New list</button>
            <button type="button" onClick={() => lists.current?.close()}>Close</button>
          </div>
        </div>
      </dialog>
    </div>
  );
}

interface TasksProps {
  items: Item[]; arriving: string[]; pile: React.MutableRefObject<Pile | null>;
  landed: (id: string) => void;
  finish: (item: Item, el: HTMLElement, hit?: number) => void;
  edit: (id: string, bits: Partial<Item>) => void;
  move: (id: string, to: number) => void;
}

function Tasks({ items, arriving, pile, landed, finish, edit, move }: TasksProps) {
  const ul = useRef<HTMLUListElement>(null), tops = useRef(new Map<string, number>());
  const flying = useRef(new Set<string>());

  useLayoutEffect(() => {
    const rows = [...(ul.current?.children ?? [])] as HTMLElement[];
    const next = new Map(rows.map((r) => [r.dataset.id!, r.offsetTop]));
    // Letters on their way back need to know where they are going, before anything slides
    for (const id of arriving) {
      if (flying.current.has(id)) continue;
      const el = rows.find((r) => r.dataset.id === id)?.querySelector<HTMLElement>(".text");
      if (!el) continue;
      flying.current.add(id);
      el.scrollIntoView({ block: "nearest" });
      pile.current?.recall(id, glyphsOf(el), parseFloat(getComputedStyle(el).fontSize)).then(() => { flying.current.delete(id); landed(id); });
    }
    if (!calm.matches) for (const r of rows) {
      const was = tops.current.get(r.dataset.id!), is = next.get(r.dataset.id!)!;
      if (was !== undefined && was !== is) r.animate([{ transform: `translateY(${was - is}px)` }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(.2,.9,.2,1)" });
      else if (was === undefined && tops.current.size && !arriving.includes(r.dataset.id!)) r.querySelector(".text")?.animate([{ fontStretch: "50%", opacity: 0 }, { fontStretch: "100%", opacity: 1 }], { duration: 380, easing: "cubic-bezier(.2,.9,.2,1)" });
    }
    tops.current = next;
  });

  return <ul className="tasks" ref={ul} aria-label="To do">{items.map((i, n) => (
    <Task key={i.id} item={i} n={n} hidden={arriving.includes(i.id)} finish={finish} edit={edit} move={move} />
  ))}</ul>;
}

function Task({ item, n, hidden, finish, edit, move }: { item: Item; n: number; hidden: boolean } & Pick<TasksProps, "finish" | "edit" | "move">) {
  const text = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(0), [writing, setWriting] = useState(false), [going, setGoing] = useState(false);
  const pen = useRef<{ x: number; y: number; on: boolean } | null>(null);

  const cross = (hit?: number) => {
    if (going) return;
    setGoing(true); setCut(1);
    setTimeout(() => { if (text.current) finish(item, text.current, hit); }, calm.matches ? 0 : 210);
  };

  // Drag along the words to cross them out; a plain click edits them
  const down = (e: RPointer) => { if (e.button === 0 && !going) pen.current = { x: e.clientX, y: e.clientY, on: false }; };
  const drag = (e: RPointer) => {
    const p = pen.current; if (!p) return;
    const dx = Math.abs(e.clientX - p.x), dy = Math.abs(e.clientY - p.y);
    if (!p.on) {
      if (dy > 10 && dy > dx) { pen.current = null; return; }
      if (dx < 8) return;
      p.on = true; e.currentTarget.setPointerCapture(e.pointerId);
    }
    const w = Math.min(text.current!.getBoundingClientRect().width, innerWidth * 0.7);
    setCut(Math.min(1, dx / (w * 0.8)));
  };
  const up = (e: RPointer) => {
    const p = pen.current; pen.current = null;
    if (!p) return;
    if (!p.on) { setValue(item.text); setWriting(true); }
    else if (cut > 0.55) cross(e.clientX);
    else setCut(0);
  };

  const [value, setValue] = useState(item.text);
  const keep = () => {
    setWriting(false);
    const v = value.trim();
    if (!v) edit(item.id, { gone: true }); else if (v !== item.text) edit(item.id, { text: v });
  };

  const lift = (e: RPointer) => {
    const li = (e.currentTarget as HTMLElement).closest("li")!, ul = li.parentElement!;
    e.preventDefault(); li.classList.add("lifted");
    const y0 = e.clientY; let to = n;
    const go = (ev: PointerEvent) => {
      li.style.translate = `0 ${ev.clientY - y0}px`;
      to = ([...ul.children] as HTMLElement[]).filter((r) => r !== li && r.getBoundingClientRect().top + r.offsetHeight / 2 < ev.clientY).length;
      ([...ul.children] as HTMLElement[]).filter((r) => r !== li).forEach((r, i) => r.classList.toggle("gap", i === to));
    };
    const end = () => {
      removeEventListener("pointermove", go); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
      li.style.translate = ""; li.classList.remove("lifted"); ul.querySelectorAll(".gap").forEach((r) => r.classList.remove("gap"));
      if (to !== n) move(item.id, to);
    };
    addEventListener("pointermove", go); addEventListener("pointerup", end); addEventListener("pointercancel", end);
  };

  return (
    <li data-id={item.id} className={going ? "going" : ""}>
      <input type="checkbox" checked={going} onChange={() => cross()} aria-label={`Done: ${item.text}`} />
      {writing ? (
        <input className="rewrite" autoFocus value={value} maxLength={500} aria-label="Edit task" onChange={(e) => setValue(e.target.value)} onBlur={keep}
          onKeyDown={(e) => { if (e.key === "Enter") keep(); if (e.key === "Escape") { setValue(item.text); setWriting(false); } }} />
      ) : (
        <span className="words" role="button" tabIndex={0} title="Click to edit, drag across to cross it out" aria-label={`Edit: ${item.text}`}
          style={{ "--cut": cut } as React.CSSProperties}
          onPointerDown={down} onPointerMove={drag} onPointerUp={up} onPointerCancel={() => { pen.current = null; setCut(0); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); setValue(item.text); setWriting(true); }
            if (e.altKey && e.key === "ArrowUp") { e.preventDefault(); move(item.id, n - 1); }
            if (e.altKey && e.key === "ArrowDown") { e.preventDefault(); move(item.id, n + 1); }
          }}>
          <span className={`text${pen.current?.on ? " cutting" : ""}`} ref={text} style={hidden ? { opacity: 0 } : undefined}>{item.text}</span>
        </span>
      )}
      <span className="grip" title="Drag to reorder, or press Alt and an arrow key" onPointerDown={lift} aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M2 5h12M2 11h12" /></svg></span>
      <button type="button" className="bin" aria-label={`Delete ${item.text}`} title="Delete" onClick={() => edit(item.id, { gone: true })}><svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3L3 13" /></svg></button>
    </li>
  );
}
