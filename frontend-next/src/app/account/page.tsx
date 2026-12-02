"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CSSProperties, FormEvent, useEffect, useState } from "react";
import { Check, Heart, Loader2, LogOut, Package, X } from "lucide-react";
import { inputClass, Note } from "@/components/AuthCard";
import { asJson, errorText } from "@/lib/api";
import { useAuth, User } from "@/lib/auth";
import { useSaved } from "@/lib/saved";

type Order = {
  _id: number;
  createdAt: string;
  totalPrice: string;
  isPaid: boolean;
  paidAt: string | null;
  isDelivered: boolean;
  deliveredAt: string | null;
  orderItems: { _id: number; name: string; qty: number }[];
};

const delay = (s: number) => ({ "--d": `${s}s` }) as CSSProperties;
const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "");

function Status({ ok, at }: { ok: boolean; at: string | null }) {
  return ok ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs text-emerald-300"><Check className="h-3 w-3" />{fmtDate(at)}</span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2.5 py-1 text-xs text-white/50"><X className="h-3 w-3" />Pending</span>
  );
}

export default function AccountPage() {
  const { user, ready, logout } = useAuth();
  const saved = useSaved().items.length;
  const router = useRouter();

  useEffect(() => {
    if (ready && !user) router.replace("/login");
  }, [ready, user, router]);

  if (!ready || !user)
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-white/50" /></div>;

  const initials = user.name.split(" ").map((s) => s[0]).join("").slice(0, 2).toUpperCase() || "U";
  return (
    <section className="mx-auto max-w-6xl px-4 pb-24 pt-32">
      <div className="enter-up mb-10 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-violet-500 via-pink-500 to-amber-400 font-display text-lg font-bold">{initials}</div>
          <div>
            <h1 className="font-display text-3xl font-bold">Hi, {user.name.split(" ")[0] || "there"}</h1>
            <p className="text-sm text-white/50">{user.email}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/saved" className="flex items-center gap-2 rounded-full border border-white/15 px-5 py-2.5 text-sm text-white/80 transition hover:bg-white/10 hover:text-white">
            <Heart className="h-4 w-4" /> Saved for later{saved > 0 && <span className="text-white/45">({saved})</span>}
          </Link>
          <button onClick={() => { void logout(); router.push("/"); }}
            className="flex items-center gap-2 rounded-full border border-white/15 px-5 py-2.5 text-sm text-white/80 transition hover:bg-white/10 hover:text-white">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <ProfileForm key={user._id} user={user} />
        <Orders key={`orders-${user._id}`} />
      </div>
    </section>
  );
}

function ProfileForm({ user }: { user: User }) {
  const { updateProfile } = useAuth();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [current, setCurrent] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  // Someone else at this device must not be able to take the account over.
  const sensitive = !!password || email.trim().toLowerCase() !== user.email.toLowerCase();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (password !== confirm) return setMsg({ ok: false, text: "Passwords do not match." });
    setSaving(true);
    try {
      const pending = await updateProfile(name, email, password, sensitive ? current : "");
      setPassword("");
      setConfirm("");
      setCurrent("");
      if (pending) setEmail(user.email);
      setMsg({ ok: true, text: pending ? `Almost done: open the link we sent to ${pending} to start using that address.` : "Profile updated." });
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) });
    }
    setSaving(false);
  };

  const input = `${inputClass} mt-1.5`;
  return (
    <form onSubmit={save} className="enter-up glass-flat h-fit space-y-4 rounded-3xl p-6" style={delay(0.05)}>
      <h2 className="font-display text-xl font-bold">Profile</h2>
      <label className="block text-xs text-white/50">Name<input className={input} autoComplete="name" maxLength={150} value={name} onChange={(e) => setName(e.target.value)} required /></label>
      <label className="block text-xs text-white/50">Email<input className={input} type="email" autoComplete="email" maxLength={150} value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
      <label className="block text-xs text-white/50">New password<input className={input} type="password" placeholder="Leave blank to keep current" autoComplete="new-password" minLength={8} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      <label className="block text-xs text-white/50">Confirm password<input className={input} type="password" autoComplete="new-password" maxLength={128} value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
      <div className="unfold !mt-0" data-open={sensitive}>
        <div>
          <label className="block pt-4 text-xs text-white/50">Current password<input className={input} type="password" placeholder="Needed to change email or password" autoComplete="current-password" maxLength={128} value={current} onChange={(e) => setCurrent(e.target.value)} required={sensitive} disabled={!sensitive} /></label>
        </div>
      </div>
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      <button disabled={saving}
        className="flex w-full items-center justify-center rounded-full bg-gradient-to-r from-violet-500 via-pink-500 to-amber-400 py-3 font-semibold transition hover:shadow-[0_0_40px_rgba(255,92,138,.6)] disabled:opacity-60">
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save changes"}
      </button>
    </form>
  );
}

function Orders() {
  const { authFetch } = useAuth();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    authFetch("/api/orders/myorders/").then((r) => asJson<Order[]>(r)).then((o) => live && setOrders(o), () => live && setFailed(true));
    return () => { live = false; };
  }, [authFetch]);

  return (
    <div className="enter-up glass-flat rounded-3xl p-6" style={delay(0.1)}>
      <h2 className="font-display text-xl font-bold">My orders</h2>
      {failed && <p className="mt-6 text-sm text-pink-300">Couldn&apos;t load your orders.</p>}
      {!orders && !failed && <div className="mt-10 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-white/40" /></div>}
      {orders?.length === 0 && (
        <div className="mt-10 flex flex-col items-center gap-3 py-10 text-center text-white/50">
          <Package className="h-10 w-10 text-white/20" />
          <p>No orders yet.</p>
        </div>
      )}
      {!!orders?.length && (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-white/40">
              <tr><th className="pb-3 font-medium">Order</th><th className="pb-3 font-medium">Date</th><th className="pb-3 font-medium">Items</th><th className="pb-3 font-medium">Total</th><th className="pb-3 font-medium">Paid</th><th className="pb-3 font-medium">Delivered</th></tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {orders.map((o) => (
                <tr key={o._id} className="transition hover:bg-white/[.03]">
                  <td className="py-3 font-mono text-white/70">#{o._id}</td>
                  <td className="py-3 text-white/70">{fmtDate(o.createdAt)}</td>
                  <td className="py-3 text-white/70">{o.orderItems.reduce((a, i) => a + i.qty, 0)}</td>
                  <td className="py-3 font-semibold">${Number(o.totalPrice).toFixed(2)}</td>
                  <td className="py-3"><Status ok={o.isPaid} at={o.paidAt} /></td>
                  <td className="py-3"><Status ok={o.isDelivered} at={o.deliveredAt} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
