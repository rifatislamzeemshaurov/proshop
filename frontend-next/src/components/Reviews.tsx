"use client";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, ChevronDown, Loader2, PenLine, Star, ThumbsUp } from "lucide-react";
import { asJson, errorText, Review, ReviewPage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useCatalog } from "@/lib/catalog";
import { Reveal } from "@/lib/motion";

const Stars = ({ n, size = "h-4 w-4" }: { n: number; size?: string }) => (
  <div className="flex" role="img" aria-label={`${n.toFixed(1)} out of 5 stars`}>
    {Array.from({ length: 5 }).map((_, i) => (
      <Star key={i} className={`${size} ${i < Math.round(n) ? "fill-amber-300 text-amber-300" : "text-white/20"}`} />
    ))}
  </div>
);

const input = "w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm outline-none focus:border-violet-400";
const EMPTY = { rating: 5, title: "", comment: "" };

type Loaded = Omit<ReviewPage, "reviews"> & { list: Review[] };
const toLoaded = ({ reviews, ...rest }: ReviewPage): Loaded => ({ ...rest, list: reviews });

/** Reviews arrive a few at a time: the newest first, then more whenever the reader asks. */
export default function Reviews({ productId, accent, rating, count }: { productId: string; accent: string; rating: number; count: number }) {
  const { user, ready, authFetch } = useAuth();
  const { refresh } = useCatalog();
  const router = useRouter();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState<"idle" | "loading" | "failed">("idle");
  const [focusId, setFocusId] = useState<number | null>(null);
  const [liked, setLiked] = useState<Set<number>>(new Set());
  const [form, setForm] = useState(false);
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Signed-in customers skip the CDN's copy, so their own review shows at once.
  const base = `/api/products/${encodeURIComponent(productId)}/reviews/`;
  const fetchPage = useCallback(async (page: number) => {
    const url = page > 1 ? `${base}?page=${page}` : base;
    return toLoaded(await asJson<ReviewPage>(await (user ? authFetch(url) : fetch(url))));
  }, [base, user, authFetch]);
  const fetcher = useRef(fetchPage);
  useEffect(() => { fetcher.current = fetchPage; }, [fetchPage]);

  useEffect(() => {
    let live = true;
    fetcher.current(1).then((d) => live && setData(d), () => live && setFailed(true));
    return () => { live = false; };
  }, [productId]);

  /** `byKeyboard`: keyboard and screen-reader users are taken to the first review that was added. */
  const loadMore = async (byKeyboard: boolean) => {
    if (!data || more === "loading") return;
    setMore("loading");
    try {
      const next = await fetchPage(data.page + 1);
      setData((d) => {
        if (!d) return next;
        // A review posted meanwhile shifts the pages by one: never show one twice.
        const known = new Set(d.list.map((r) => r._id));
        return { ...next, list: [...d.list, ...next.list.filter((r) => !known.has(r._id))] };
      });
      if (byKeyboard) setFocusId(next.list[0]?._id ?? null);
      setMore("idle");
    } catch {
      setMore("failed");
    }
  };

  useEffect(() => {
    if (focusId !== null) document.getElementById(`review-${focusId}`)?.focus({ preventScroll: true });
  }, [focusId]);

  const avg = data ? data.average : rating;
  const total = data ? data.count : count;
  const dist = [5, 4, 3, 2, 1].map((s) => ({ s, c: data?.ratings[String(s)] ?? 0 }));

  const write = () => {
    if (ready && !user) router.push(`/login?next=${encodeURIComponent(`/product/${productId}`)}`);
    else setForm(!form);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await asJson(await authFetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) }));
      setData(await fetchPage(1)); // theirs is the newest, so it leads the list
      setMore("idle");
      void refresh(); // the product's rating changed
      setDraft(EMPTY);
      setForm(false);
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  };

  return (
    <section className="mt-32">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm uppercase tracking-[0.3em]" style={{ color: accent }}>Reviews</p>
          <h2 className="font-display mt-2 text-4xl font-extrabold">What people are saying</h2>
        </div>
        <button onClick={write} aria-expanded={form} className="glass-flat flex items-center gap-2 rounded-full px-5 py-3 text-sm font-semibold hover:bg-white/10">
          <PenLine className="h-4 w-4" /> Write a review
        </button>
      </div>

      <div className="grid gap-8 lg:grid-cols-[300px_1fr]">
        {/* Summary of every review, not only the ones shown */}
        <div className="glass-flat h-fit rounded-3xl p-6 lg:sticky lg:top-28">
          <div className="font-display text-6xl font-bold">{avg.toFixed(1)}</div>
          <Stars n={avg} size="h-5 w-5" />
          <p className="mt-1 text-sm text-white/50">Based on {total} {total === 1 ? "review" : "reviews"}</p>
          <div className="mt-6 space-y-2">
            {dist.map(({ s, c }) => (
              <div key={s} className="flex items-center gap-3 text-sm">
                <span className="w-3 text-white/60">{s}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/10">
                  <Reveal kind="reveal-bar" className="h-full rounded-full" style={{ background: accent, width: `${total ? (c / total) * 100 : 0}%` }} />
                </div>
                <span className="w-4 text-right text-white/40">{c}</span>
              </div>
            ))}
          </div>
        </div>

        {/* List */}
        <div className="space-y-4">
          <div className="unfold !mb-0" data-open={form}>
            <div>
              <form onSubmit={submit} className="glass-flat mb-4 space-y-3 rounded-3xl p-6">
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button type="button" key={s} onClick={() => setDraft({ ...draft, rating: s })} aria-label={`${s} stars`} aria-pressed={s === draft.rating}>
                      <Star className={`h-6 w-6 transition hover:scale-110 ${s <= draft.rating ? "fill-amber-300 text-amber-300" : "text-white/20"}`} />
                    </button>
                  ))}
                </div>
                {user && <p className="text-xs text-white/50">Posting as {user.name}</p>}
                <input value={draft.title} maxLength={120} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Review title" aria-label="Review title" className={input} />
                <textarea value={draft.comment} required maxLength={2000} onChange={(e) => setDraft({ ...draft, comment: e.target.value })} rows={3} placeholder="Share your experience…" aria-label="Your review" className={`${input} resize-none`} />
                {error && <p role="alert" className="rounded-xl bg-pink-500/10 px-4 py-2 text-sm text-pink-300">{error}</p>}
                <button disabled={busy} className="flex items-center gap-2 rounded-full bg-gradient-to-r from-violet-500 via-pink-500 to-amber-400 px-6 py-3 text-sm font-semibold disabled:opacity-60">
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />} Post review
                </button>
              </form>
            </div>
          </div>

          {!data && !failed && <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-white/40" /></div>}
          {failed && <p className="glass-flat rounded-3xl p-8 text-center text-white/50">Reviews couldn&apos;t be loaded right now.</p>}
          {data?.list.length === 0 && <p className="glass-flat rounded-3xl p-8 text-center text-white/50">No reviews yet. Be the first!</p>}

          {data?.list.map((r, i) => (
            <Reveal as="article" key={r._id} id={`review-${r._id}`} tabIndex={-1} delay={(i % 4) * 0.05}
              className="glass-flat rounded-3xl p-6 outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="grid h-11 w-11 place-items-center rounded-full font-bold text-black" style={{ background: accent }}>
                    {r.name.split(" ").map((w) => w[0]).join("").slice(0, 2) || "?"}
                  </div>
                  <div>
                    <p className="flex items-center gap-1.5 font-semibold">
                      {r.name || "Customer"}
                      {r.verified && <span className="flex items-center gap-1 text-xs font-normal text-emerald-400"><BadgeCheck className="h-3.5 w-3.5" /> Verified buyer</span>}
                    </p>
                    <p className="text-xs text-white/40">{new Date(r.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</p>
                  </div>
                </div>
                <Stars n={r.rating} />
              </div>
              {r.title && <h3 className="mt-4 font-semibold">{r.title}</h3>}
              <p className="mt-1 whitespace-pre-line break-words leading-relaxed text-white/70">{r.comment}</p>
              <button
                onClick={() => setLiked((s) => { const n = new Set(s); if (!n.delete(r._id)) n.add(r._id); return n; })}
                aria-pressed={liked.has(r._id)}
                className={`mt-4 flex items-center gap-2 text-xs transition ${liked.has(r._id) ? "text-pink-400" : "text-white/40 hover:text-white"}`}
              >
                <ThumbsUp className={`h-3.5 w-3.5 ${liked.has(r._id) ? "fill-current" : ""}`} /> Helpful ({r.helpful + (liked.has(r._id) ? 1 : 0)})
              </button>
            </Reveal>
          ))}

          {data && data.pages > 1 && (
            <div className="flex flex-col items-center gap-3 pt-4">
              <p className="text-xs text-white/40" aria-live="polite">Showing {data.list.length} of {data.count} reviews</p>
              {data.page < data.pages && (
                <button onClick={(e) => void loadMore(e.detail === 0)} disabled={more === "loading"}
                  className="glass-flat group flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold transition hover:bg-white/10 disabled:opacity-60">
                  {more === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ChevronDown className="h-4 w-4 transition group-hover:translate-y-0.5" />}
                  {more === "loading" ? "Loading reviews…" : "Show more reviews"}
                </button>
              )}
              {more === "failed" && <p role="alert" className="text-xs text-pink-300">Couldn&apos;t load more reviews. Please try again.</p>}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
