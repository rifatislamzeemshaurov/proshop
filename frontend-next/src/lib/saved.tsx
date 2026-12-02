"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Heart, X } from "lucide-react";
import { ApiProduct, asJson, errorText, toProduct } from "./api";
import { useAuth } from "./auth";
import { useCatalog } from "./catalog";
import { Product } from "./products";

/**
 * Save for later: each customer's list lives on the server, so it follows them to
 * any device. Changes show at once and are put back if the server refuses them.
 */

export type SavedEntry = { id: string; savedAt: string; product: Product };
type Notice = { text: string; at: number; link?: boolean; error?: boolean };
type Ctx = {
  /** Newest first, with live prices and stock. */
  items: SavedEntry[];
  /** The list has arrived (or nobody is signed in, so there is none). */
  ready: boolean;
  failed: boolean;
  has: (id: string) => boolean;
  /** Visitors are sent to sign in, and it is saved once they have. Resolves to whether it is saved now. */
  save: (id: string, quiet?: boolean) => Promise<boolean>;
  remove: (id: string, quiet?: boolean) => Promise<boolean>;
  reload: () => void;
};

const SavedCtx = createContext<Ctx | null>(null);
const SYNC = "saved-changed"; // tells this customer's other tabs to look again
const AFTER_SIGN_IN = "save-after-sign-in";

type Row = { product: ApiProduct; savedAt: string };
type List = { owner: number; rows: SavedEntry[] };

export function SavedProvider({ children }: { children: ReactNode }) {
  const { user, ready: authReady, authFetch } = useAuth();
  const { find } = useCatalog();
  const router = useRouter();
  const [list, setList] = useState<List | null>(null);
  const [failed, setFailed] = useState<number | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [version, setVersion] = useState(0); // "try again" asks the server once more
  const busy = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const userId = user?._id ?? null;
  const rows = list && list.owner === userId ? list.rows : null; // never someone else's list
  const latest = useRef(rows);
  useEffect(() => { latest.current = rows; });

  const tell = useCallback((n: Omit<Notice, "at">) => {
    clearTimeout(timer.current);
    setNotice({ ...n, at: Date.now() });
    timer.current = setTimeout(() => setNotice(null), n.error ? 5000 : 3500);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    if (!userId) return;
    let live = true;
    const pull = () => authFetch("/api/users/saved/").then((r) => asJson<Row[]>(r)).then(
      (data) => {
        if (!live) return;
        setList({ owner: userId, rows: data.map((r) => ({ id: String(r.product._id), savedAt: r.savedAt, product: toProduct(r.product) })) });
        setFailed(null);
      },
      () => { if (live) setFailed(userId); },
    );
    void pull();
    // A change made in another tab shows here too.
    const onStorage = (e: StorageEvent) => { if (e.key === SYNC) void pull(); };
    window.addEventListener("storage", onStorage);
    return () => { live = false; window.removeEventListener("storage", onStorage); };
  }, [userId, authFetch, version]);

  const changed = () => { try { localStorage.setItem(SYNC, String(Date.now())); } catch {} };
  const edit = useCallback(
    (fn: (rows: SavedEntry[]) => SavedEntry[]) => setList((l) => (l && l.owner === userId ? { ...l, rows: fn(l.rows) } : l)),
    [userId],
  );

  const save = useCallback(async (id: string, quiet = false) => {
    if (!userId) {
      try { sessionStorage.setItem(AFTER_SIGN_IN, id); } catch {}
      router.push(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return false;
    }
    const product = find(id);
    if (!product || busy.current.has(id)) return !!latest.current?.some((r) => r.id === id);
    const already = !!latest.current?.some((r) => r.id === id);
    busy.current.add(id);
    if (!already) edit((r) => [{ id, savedAt: new Date().toISOString(), product }, ...r]);
    try {
      await asJson(await authFetch("/api/users/saved/", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: Number(id) }),
      }));
      changed();
      if (!quiet) tell({ text: `${product.name} is saved for later`, link: true });
      return true;
    } catch (err) {
      if (!already) edit((r) => r.filter((x) => x.id !== id));
      tell({ text: errorText(err), error: true });
      return false;
    } finally {
      busy.current.delete(id);
    }
  }, [userId, find, authFetch, router, tell, edit]);

  const remove = useCallback(async (id: string, quiet = false) => {
    const entry = latest.current?.find((r) => r.id === id);
    if (!userId || !entry || busy.current.has(id)) return false;
    busy.current.add(id);
    edit((r) => r.filter((x) => x.id !== id));
    try {
      const res = await authFetch(`/api/users/saved/${encodeURIComponent(id)}/`, { method: "DELETE" });
      if (!res.ok) await asJson(res); // throws the server's explanation
      changed();
      if (!quiet) tell({ text: `${entry.product.name} removed from your saved items` });
      return true;
    } catch (err) {
      edit((r) => (r.some((x) => x.id === id) ? r : [...r, entry].sort((a, b) => b.savedAt.localeCompare(a.savedAt))));
      tell({ text: errorText(err), error: true });
      return false;
    } finally {
      busy.current.delete(id);
    }
  }, [userId, authFetch, tell, edit]);

  // Someone who tapped "save" before signing in finds it saved when they come back.
  const loaded = rows !== null;
  useEffect(() => {
    if (!loaded) return;
    let pending = "";
    try {
      pending = sessionStorage.getItem(AFTER_SIGN_IN) ?? "";
      sessionStorage.removeItem(AFTER_SIGN_IN);
    } catch {}
    if (pending) queueMicrotask(() => void save(pending));
  }, [loaded, save]);

  const value = useMemo<Ctx>(() => {
    // Live catalog data where it has it: the price or stock may have changed since.
    const items = (rows ?? []).map((r) => ({ ...r, product: find(r.id) ?? r.product }));
    const ids = new Set(items.map((i) => i.id));
    return {
      items,
      ready: authReady && (!userId || rows !== null || failed === userId),
      failed: !!userId && failed === userId && rows === null,
      has: (id) => ids.has(id),
      save, remove,
      reload: () => setVersion((v) => v + 1),
    };
  }, [rows, find, authReady, userId, failed, save, remove]);

  return (
    <SavedCtx.Provider value={value}>
      {children}
      {notice && (
        <div key={notice.at} role="status"
          className="enter-up fixed bottom-6 left-1/2 z-[85] flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-full border border-white/10 bg-[#14111f]/95 py-2 pl-4 pr-2 text-sm shadow-[0_20px_60px_-15px_rgba(0,0,0,.8)] sm:left-6 sm:translate-x-0">
          {!notice.error && <Heart className="h-4 w-4 shrink-0 fill-pink-500 text-pink-500" />}
          <span className={`truncate ${notice.error ? "text-pink-300" : "text-white/90"}`}>{notice.text}</span>
          {notice.link && (
            <Link href="/saved" onClick={() => setNotice(null)} className="shrink-0 rounded-full bg-white px-3 py-1 text-xs font-semibold text-black transition hover:scale-105">
              View saved
            </Link>
          )}
          <button onClick={() => setNotice(null)} aria-label="Dismiss" className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-white/50 transition hover:bg-white/10 hover:text-white">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </SavedCtx.Provider>
  );
}

export const useSaved = () => {
  const c = useContext(SavedCtx);
  if (!c) throw new Error("useSaved outside provider");
  return c;
};
