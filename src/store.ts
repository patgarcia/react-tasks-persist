// Lists live in localStorage first. Every item carries the time it last changed,
// so two copies of a list can always be merged: the newest change to each item wins.

export interface Item {
  id: string;
  text: string;
  done: boolean;
  order: number;
  t: number;
  gone?: boolean;
}

export interface List {
  id: string;
  title: string;
  titleT: number;
  items: Record<string, Item>;
  /** Set once the list is online. It is the link, the address and the key. */
  secret?: string;
}

export interface State {
  current: string;
  lists: Record<string, List>;
}

const KEY = "checklist.v2";
const OLD_KEY = "react-ts-checklist-localstorage";
const A_MONTH = 30 * 24 * 3600 * 1000;

export const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, "0")).join("");

export const newList = (extra: Partial<List> = {}): List => ({
  id: newId(), title: "", titleT: 0, items: {}, ...extra,
});

const clean = (raw: unknown): Record<string, Item> => {
  const out: Record<string, Item> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const v of Object.values(raw as Record<string, Partial<Item>>)) {
    if (!v || typeof v.id !== "string" || typeof v.text !== "string") continue;
    const t = Number(v.t) || 0;
    if (v.gone && Date.now() - t > A_MONTH) continue;
    out[v.id] = { id: v.id, text: v.text.slice(0, 500), done: !!v.done, order: Number(v.order) || 0, t, ...(v.gone ? { gone: true } : {}) };
  }
  return out;
};

export const read = (): State => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as State | null;
    if (saved?.lists?.[saved.current]) {
      for (const l of Object.values(saved.lists)) l.items = clean(l.items);
      return saved;
    }
  } catch { /* unreadable: start fresh below */ }

  // Bring over whatever the first version of this app had saved
  const list = newList();
  try {
    const old = JSON.parse(localStorage.getItem(OLD_KEY) ?? "[]") as { description: string; checked?: boolean }[];
    old.forEach(({ description, checked }, i) => {
      const id = newId();
      list.items[id] = { id, text: String(description), done: !!checked, order: i, t: Date.now() };
    });
  } catch { /* nothing to bring over */ }
  return { current: list.id, lists: { [list.id]: list } };
};

export const write = (state: State) => {
  try {
    const text = JSON.stringify(state);
    if (localStorage.getItem(KEY) !== text) localStorage.setItem(KEY, text);
    return true;
  } catch { return false; }
};

export const onOtherTab = (fn: () => void) => {
  const heard = (e: StorageEvent) => { if (e.key === KEY) fn(); };
  window.addEventListener("storage", heard);
  return () => window.removeEventListener("storage", heard);
};

type Shared = Pick<List, "title" | "titleT" | "items">;

// On a tie both sides must pick the same winner, or two devices would argue forever
const beats = (a: Item, b: Item) => a.t > b.t || (a.t === b.t && JSON.stringify(a) > JSON.stringify(b));

/** Returns `mine` itself when `theirs` has nothing new. */
export const merge = <T extends Shared>(mine: T, theirs: Shared): T => {
  const items = { ...mine.items };
  let changed = false;
  for (const v of Object.values(clean(theirs.items))) {
    if (!items[v.id] || beats(v, items[v.id])) { items[v.id] = v; changed = true; }
  }
  const titleT = Number(theirs.titleT) || 0;
  const newer = titleT > mine.titleT || (titleT === mine.titleT && String(theirs.title) > mine.title);
  if (!changed && !newer) return mine;
  return { ...mine, items, ...(newer ? { title: String(theirs.title).slice(0, 80), titleT } : {}) };
};

/** True when `mine` has something `theirs` has not seen yet. */
export const isAhead = (mine: Shared, theirs: Shared) => {
  const base = { title: String(theirs.title), titleT: Number(theirs.titleT) || 0, items: clean(theirs.items) };
  return merge(base, mine) !== base;
};
