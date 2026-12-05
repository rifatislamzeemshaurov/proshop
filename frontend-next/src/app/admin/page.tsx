"use client";
import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, DollarSign, KeyRound, Loader2, Package, Pencil, Plus, RefreshCw, Search, ShoppingCart, Trash2, Truck, Users, X } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useCatalog } from "@/lib/catalog";
import { ApiProduct, asJson, errorText, imageFor } from "@/lib/api";
import { thumb } from "@/lib/image-loader";
import TwoFactorSetup, { RecoveryCodes } from "@/components/TwoFactorSetup";

type AdminUser = { _id: number; name: string; email: string; isAdmin: boolean };
type Order = {
  _id: number; createdAt: string; totalPrice: string; isPaid: boolean; isDelivered: boolean; paymentMethod: string;
  user: { name?: string; email?: string } | null;
  orderItems: { _id: number; name: string; qty: number; price: string }[];
  shippingAddress: { address: string; city: string; postalCode: string; country: string } | false;
};
type Tab = "Overview" | "Products" | "Orders" | "Users";
type Confirm = { title: string; text: string; action: string; run: () => Promise<void> };

const TABS: Tab[] = ["Overview", "Products", "Orders", "Users"];
const LOW_STOCK = 5;
const money = (n: number | string) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n));
const date = (d: string) => new Date(d).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
const input = "w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-base text-white outline-none transition placeholder:text-white/30 focus:border-violet-400/70 focus:ring-4 focus:ring-violet-500/15";
const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold transition hover:bg-violet-500 disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 px-4 py-2.5 text-sm transition hover:bg-white/10 disabled:opacity-50";
const iconBtn = "grid h-9 w-9 place-items-center rounded-lg text-white/60 transition hover:bg-white/10 hover:text-white disabled:opacity-30";

function Badge({ tone, children }: { tone: "good" | "warn" | "bad" | "mute"; children: ReactNode }) {
  const tones = { good: "bg-emerald-500/15 text-emerald-300", warn: "bg-amber-500/15 text-amber-200", bad: "bg-rose-500/15 text-rose-300", mute: "bg-white/10 text-white/60" };
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

function Stock({ n }: { n: number }) {
  return <Badge tone={n === 0 ? "bad" : n <= LOW_STOCK ? "warn" : "good"}>{n === 0 ? "Sold out" : `${n} in stock`}</Badge>;
}

function OrderStatus({ o }: { o: Order }) {
  if (o.paymentMethod === "Stripe (refunded)") return <Badge tone="bad">Refunded</Badge>;
  if (!o.isPaid) return <Badge tone="mute">Awaiting payment</Badge>;
  return o.isDelivered ? <Badge tone="good">Delivered</Badge> : <Badge tone="warn">To deliver</Badge>;
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; d?.showModal(); return () => d?.close(); }, []);
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onClose(); }} aria-label={title}
      className="m-auto max-h-[90vh] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-white/10 bg-[#13101c] p-6 text-white backdrop:bg-black/70">
      <div className="mb-5 flex items-center justify-between"><h2 className="text-lg font-semibold">{title}</h2><button onClick={onClose} className={iconBtn} aria-label="Close"><X className="h-5 w-5" /></button></div>
      {children}
    </dialog>
  );
}

const Problem = ({ text }: { text: string }) => (text ? <p role="alert" className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{text}</p> : null);

type Call = (path: string, method?: string, body?: object | FormData) => Promise<unknown>;

function ProductForm({ product, call, onSaved, onClose }: { product: ApiProduct | null; call: Call; onSaved: () => void; onClose: () => void }) {
  const [saved, setSaved] = useState(product);
  const [f, setF] = useState({
    name: product?.name ?? "", brand: product?.brand ?? "", category: product?.category ?? "",
    price: product?.price ?? "", countInStock: String(product?.countInStock ?? 0), description: product?.description ?? "",
  });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      // After a create, a failed image upload retries as an update rather than a duplicate.
      const p = (await call(saved ? `/api/products/update/${saved._id}/` : "/api/products/create/", saved ? "PUT" : "POST", f)) as ApiProduct;
      setSaved(p);
      if (file) {
        const fd = new FormData();
        fd.set("product_id", String(p._id));
        fd.set("image", file);
        await call("/api/products/upload/", "POST", fd);
      }
      onSaved();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  const text = (k: "name" | "brand" | "category" | "price" | "countInStock", label: string, extra = {}) => (
    <label className="block space-y-1.5 text-sm text-white/70"><span>{label}</span>
      <input required maxLength={200} className={input} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} />
    </label>
  );
  return (
    <form onSubmit={submit} className="space-y-4">
      {text("name", "Name")}
      <div className="grid gap-4 sm:grid-cols-2">
        {text("brand", "Brand")}{text("category", "Category")}
        {text("price", "Price (USD)", { type: "number", min: 0.5, max: 99999.99, step: 0.01 })}
        {text("countInStock", "Stock", { type: "number", min: 0, step: 1 })}
      </div>
      <label className="block space-y-1.5 text-sm text-white/70"><span>Description</span><textarea rows={4} className={input} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
      <label className="block space-y-1.5 text-sm text-white/70"><span>Image (JPG, PNG or WebP, up to 5 MB)</span>
        <span className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {saved && <img src={thumb(imageFor(saved.image))} alt="" className="h-14 w-14 rounded-lg bg-white object-cover" />}
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="min-w-0 flex-1 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-white" />
        </span>
      </label>
      <Problem text={error} />
      <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={secondary}>Cancel</button><button disabled={busy} className={primary}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save product</button></div>
    </form>
  );
}

function UserForm({ user, self, call, onSaved, onClose }: { user: AdminUser; self: boolean; call: Call; onSaved: () => void; onClose: () => void }) {
  const [f, setF] = useState({ name: user.name, email: user.email, isAdmin: user.isAdmin });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try { await call(`/api/users/update/${user._id}/`, "PUT", f); onSaved(); } catch (err) { setError(errorText(err)); setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block space-y-1.5 text-sm text-white/70"><span>Name</span><input required maxLength={150} className={input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label className="block space-y-1.5 text-sm text-white/70"><span>Email</span><input required type="email" maxLength={150} className={input} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
      <label className="flex items-center gap-3 text-sm"><input type="checkbox" disabled={self} checked={f.isAdmin} onChange={(e) => setF({ ...f, isAdmin: e.target.checked })} className="h-4 w-4 accent-violet-500" /> Admin access {self && <span className="text-white/40">(you can&apos;t remove your own)</span>}</label>
      <Problem text={error} />
      <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={secondary}>Cancel</button><button disabled={busy} className={primary}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save user</button></div>
    </form>
  );
}

function ConfirmBox({ c, onClose }: { c: Confirm; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async () => { setBusy(true); setError(""); try { await c.run(); onClose(); } catch (e) { setError(errorText(e)); setBusy(false); } };
  return (
    <Modal title={c.title} onClose={onClose}>
      <p className="mb-5 text-sm text-white/70">{c.text}</p>
      <Problem text={error} />
      <div className="mt-5 flex justify-end gap-2"><button onClick={onClose} className={secondary}>Cancel</button><button onClick={go} disabled={busy} className={primary}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{c.action}</button></div>
    </Modal>
  );
}

function OrderDetails({ o }: { o: Order }) {
  const a = o.shippingAddress;
  return (
    <div className="space-y-5 text-sm">
      <div className="flex items-center justify-between"><span className="text-white/60">{date(o.createdAt)}</span><OrderStatus o={o} /></div>
      <p>{o.user?.name || "Deleted customer"}<span className="block text-white/50">{o.user?.email}</span></p>
      {a && <p className="text-white/70">{a.address}, {a.city} {a.postalCode}, {a.country}</p>}
      <ul className="divide-y divide-white/10 border-y border-white/10">
        {o.orderItems.map((i) => <li key={i._id} className="flex justify-between gap-4 py-3"><span>{i.name} × {i.qty}</span><span className="tabular-nums">{money(Number(i.price) * i.qty)}</span></li>)}
      </ul>
      <p className="flex justify-between text-base font-semibold"><span>Total</span><span>{money(o.totalPrice)}</span></p>
    </div>
  );
}

/** A fresh set of recovery codes; the old ones stop working. Asks for the password first. */
function NewRecoveryCodes({ call, onClose }: { call: Call; onClose: () => void }) {
  const [password, setPassword] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      setCodes(((await call("/api/users/two-factor/recovery-codes/", "POST", { password })) as { recoveryCodes: string[] }).recoveryCodes);
    } catch (err) { setError(errorText(err)); }
    setPassword("");
    setBusy(false);
  };
  if (codes)
    return (
      <div className="space-y-5 text-sm text-white/70">
        <p>Your old recovery codes no longer work. Keep these somewhere safe: each lets you in once.</p>
        <RecoveryCodes codes={codes} />
        <div className="flex justify-end"><button onClick={onClose} className={primary}>Done</button></div>
      </div>
    );
  return (
    <form onSubmit={submit} className="space-y-4 text-sm text-white/70">
      <p>Used some recovery codes, or lost them? Make a new set of ten. The old ones stop working.</p>
      <input required type="password" className={input} placeholder="Your password" aria-label="Your password" autoComplete="current-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
      <Problem text={error} />
      <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={secondary}>Cancel</button><button disabled={busy} className={primary}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Make new codes</button></div>
    </form>
  );
}

function Table({ heads, empty, children }: { heads: string[]; empty: boolean; children: ReactNode }) {
  if (empty) return <p className="py-16 text-center text-sm text-white/50">Nothing to show.</p>;
  return (
    <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm">
      <thead className="text-xs text-white/50"><tr>{heads.map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-white/5 [&_td]:px-4 [&_td]:py-3 [&_tr:hover]:bg-white/[.03]">{children}</tbody>
    </table></div>
  );
}

export default function AdminPage() {
  const { user, ready, authFetch } = useAuth();
  const { refresh } = useCatalog();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("Overview");
  const [q, setQ] = useState("");
  const [data, setData] = useState<{ products: ApiProduct[]; orders: Order[]; users: AdminUser[] } | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<{ product: ApiProduct | null } | null>(null);
  const [editUser, setEditUser] = useState<AdminUser | null>(null);
  const [viewing, setViewing] = useState<Order | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [newCodes, setNewCodes] = useState(false);

  const call: Call = useCallback(async (path, method = "GET", body) => {
    const isForm = body instanceof FormData;
    const res = await authFetch(path, {
      method,
      headers: body && !isForm ? { "Content-Type": "application/json" } : {},
      body: isForm ? body : body ? JSON.stringify(body) : undefined,
    });
    return asJson(res);
  }, [authFetch]);

  const isAdmin = !!user?.isAdmin;
  const verified = !!user?.verified;
  const load = useCallback(async () => {
    try {
      const [products, orders, users] = await Promise.all([call("/api/products/all/"), call("/api/orders/"), call("/api/users/")]);
      setData({ products: products as ApiProduct[], orders: orders as Order[], users: users as AdminUser[] });
      setError("");
    } catch (e) { setError(errorText(e)); }
  }, [call]);

  useEffect(() => {
    if (!ready) return;
    if (!user) router.replace("/login?next=/admin");
    else if (!isAdmin) router.replace("/account");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    else if (verified) void load();
  }, [ready, user, isAdmin, verified, router, load]);

  const changed = async () => { await Promise.all([load(), refresh()]); };

  if (ready && isAdmin && !verified) return <TwoFactorSetup />;
  if (!ready || !isAdmin || (!data && !error))
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-white/50" /></div>;

  const { products, orders, users } = data ?? { products: [], orders: [], users: [] };
  const has = (...s: (string | number | undefined)[]) => s.join(" ").toLowerCase().includes(q.trim().toLowerCase());
  const paid = orders.filter((o) => o.isPaid);
  const toDeliver = paid.filter((o) => !o.isDelivered);
  const low = products.filter((p) => p.countInStock <= LOW_STOCK);

  const deliver = (o: Order) => setConfirm({ title: `Deliver order #${o._id}`, text: "Mark this order as delivered? This can't be undone here.", action: "Mark delivered", run: async () => { await call(`/api/orders/${o._id}/deliver/`, "PUT"); await load(); } });

  const orderRows = (list: Order[]) => (
    <Table heads={["Order", "Date", "Customer", "Total", "Status", ""]} empty={!list.length}>
      {list.map((o) => (
        <tr key={o._id}>
          <td><button onClick={() => setViewing(o)} className="font-medium text-violet-300 hover:underline">#{o._id}</button></td>
          <td className="text-white/60">{date(o.createdAt)}</td><td>{o.user?.name || "Deleted customer"}</td>
          <td className="tabular-nums">{money(o.totalPrice)}</td><td><OrderStatus o={o} /></td>
          <td className="text-right">{o.isPaid && !o.isDelivered && <button onClick={() => deliver(o)} className={`${secondary} !py-1.5`}><Truck className="h-4 w-4" /> Deliver</button>}</td>
        </tr>
      ))}
    </Table>
  );

  return (
    <section className="mx-auto min-h-screen max-w-6xl px-4 pb-32 pt-32">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div><h1 className="font-display text-3xl font-bold">Admin</h1><p className="mt-1 text-sm text-white/50">Signed in as {user.email}</p></div>
        <div className="flex gap-2">
          <button onClick={() => setNewCodes(true)} className={secondary}><KeyRound className="h-4 w-4" /> Recovery codes</button>
          <button onClick={changed} className={secondary}><RefreshCw className="h-4 w-4" /> Refresh</button>
        </div>
      </div>
      <nav className="mb-6 mt-8 flex gap-1 overflow-x-auto border-b border-white/10" aria-label="Admin sections">
        {TABS.map((t) => (
          <button key={t} aria-current={tab === t ? "page" : undefined} onClick={() => { setTab(t); setQ(""); }}
            className={`whitespace-nowrap border-b-2 px-4 py-3 text-sm font-medium transition ${tab === t ? "border-violet-400 text-white" : "border-transparent text-white/50 hover:text-white"}`}>
            {t}{t === "Orders" && toDeliver.length > 0 && <span className="ml-2 rounded-full bg-amber-500/20 px-2 py-0.5 text-xs text-amber-200">{toDeliver.length}</span>}
          </button>
        ))}
      </nav>
      <div className="mb-4"><Problem text={error} /></div>

      {data && tab === "Overview" && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: DollarSign, label: "Paid revenue", value: money(paid.reduce((a, o) => a + Number(o.totalPrice), 0)) },
              { icon: ShoppingCart, label: "Paid orders", value: paid.length },
              { icon: Package, label: "Products", value: products.length },
              { icon: Users, label: "Users", value: users.length },
            ].map(({ icon: I, label, value }) => (
              <div key={label} className="glass-flat rounded-2xl p-5"><p className="flex items-center gap-2 text-sm text-white/60"><I className="h-4 w-4 text-violet-300" />{label}</p><p className="mt-3 text-2xl font-bold tabular-nums">{value}</p></div>
            ))}
          </div>
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="glass-flat min-w-0 rounded-2xl p-2"><h2 className="px-4 pb-1 pt-4 font-semibold">Recent orders</h2>{orderRows(orders.slice(0, 6))}</div>
            <div className="glass-flat rounded-2xl p-6">
              <h2 className="mb-4 flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4 text-amber-300" /> Low stock</h2>
              {!low.length && <p className="flex items-center gap-2 text-sm text-white/60"><Check className="h-4 w-4 text-emerald-300" /> Everything is well stocked.</p>}
              <ul className="space-y-3">{low.map((p) => <li key={p._id} className="flex items-center justify-between gap-3 text-sm"><button onClick={() => setEditing({ product: p })} className="text-left hover:underline">{p.name}</button><Stock n={p.countInStock} /></li>)}</ul>
            </div>
          </div>
        </div>
      )}

      {data && tab !== "Overview" && (
        <div className="glass-flat rounded-2xl p-2">
          <div className="flex flex-wrap items-center gap-3 p-3">
            <label className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${tab.toLowerCase()}`} aria-label={`Search ${tab.toLowerCase()}`} className={`${input} pl-10`} /></label>
            {tab === "Products" && <button onClick={() => setEditing({ product: null })} className={primary}><Plus className="h-4 w-4" /> Add product</button>}
          </div>
          {tab === "Products" && (
            <Table heads={["Product", "Category", "Price", "Stock", ""]} empty={!products.some((p) => has(p.name, p.brand, p.category))}>
              {products.filter((p) => has(p.name, p.brand, p.category)).map((p) => (
                <tr key={p._id}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <td><span className="flex items-center gap-3"><img src={thumb(imageFor(p.image))} alt="" loading="lazy" className="h-11 w-11 rounded-lg bg-white object-cover" /><span className="font-medium">{p.name}<span className="block text-xs font-normal text-white/50">{p.brand}</span></span></span></td>
                  <td className="text-white/60">{p.category}</td><td className="tabular-nums">{money(p.price)}</td><td><Stock n={p.countInStock} /></td>
                  <td><span className="flex justify-end">
                    <button onClick={() => setEditing({ product: p })} className={iconBtn} aria-label={`Edit ${p.name}`}><Pencil className="h-4 w-4" /></button>
                    <button onClick={() => setConfirm({ title: "Delete product", text: `Delete "${p.name}" from the store? Past orders keep their record of it.`, action: "Delete", run: async () => { await call(`/api/products/delete/${p._id}/`, "DELETE"); await changed(); } })} className={iconBtn} aria-label={`Delete ${p.name}`}><Trash2 className="h-4 w-4" /></button>
                  </span></td>
                </tr>
              ))}
            </Table>
          )}
          {tab === "Orders" && orderRows(orders.filter((o) => has(`#${o._id}`, o.user?.name, o.user?.email)))}
          {tab === "Users" && (
            <Table heads={["Name", "Email", "Role", ""]} empty={!users.some((u) => has(u.name, u.email))}>
              {users.filter((u) => has(u.name, u.email)).map((u) => (
                <tr key={u._id}>
                  <td className="font-medium">{u.name}</td><td className="text-white/60">{u.email}</td><td><Badge tone={u.isAdmin ? "good" : "mute"}>{u.isAdmin ? "Admin" : "Customer"}</Badge></td>
                  <td><span className="flex justify-end">
                    <button onClick={() => setEditUser(u)} className={iconBtn} aria-label={`Edit ${u.name}`}><Pencil className="h-4 w-4" /></button>
                    <button disabled={u._id === user._id} onClick={() => setConfirm({ title: "Delete user", text: `Delete the account for ${u.email}? Their past orders are kept.`, action: "Delete", run: async () => { await call(`/api/users/delete/${u._id}/`, "DELETE"); await load(); } })} className={iconBtn} aria-label={`Delete ${u.name}`}><Trash2 className="h-4 w-4" /></button>
                  </span></td>
                </tr>
              ))}
            </Table>
          )}
        </div>
      )}

      {editing && <Modal title={editing.product ? "Edit product" : "Add product"} onClose={() => { setEditing(null); void changed(); }}><ProductForm product={editing.product} call={call} onClose={() => { setEditing(null); void changed(); }} onSaved={() => { setEditing(null); void changed(); }} /></Modal>}
      {editUser && <Modal title="Edit user" onClose={() => setEditUser(null)}><UserForm user={editUser} self={editUser._id === user._id} call={call} onClose={() => setEditUser(null)} onSaved={() => { setEditUser(null); void load(); }} /></Modal>}
      {viewing && <Modal title={`Order #${viewing._id}`} onClose={() => setViewing(null)}><OrderDetails o={viewing} /></Modal>}
      {confirm && <ConfirmBox c={confirm} onClose={() => setConfirm(null)} />}
      {newCodes && <Modal title="Recovery codes" onClose={() => setNewCodes(false)}><NewRecoveryCodes call={call} onClose={() => setNewCodes(false)} /></Modal>}
    </section>
  );
}
