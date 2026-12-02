"use client";
import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import Image from "@/components/ProductImage";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { AlertCircle, ArrowLeft, Check, Loader2, Lock, RotateCcw, ShieldCheck, Truck } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useCart } from "@/lib/cart";
import { asJson, errorText, imageFor } from "@/lib/api";
import { thumb } from "@/lib/image-loader";

type Address = { address: string; city: string; postalCode: string; country: string };
type Order = {
  _id: number; totalPrice: string; shippingPrice: string; isPaid: boolean; paymentMethod: string;
  orderItems: { _id: number; product: number; name: string; qty: number; price: string; image: string }[];
  shippingAddress: Address | false;
};

const PK = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
let stripePromise: Promise<Stripe | null> | undefined;
const getStripe = () => (stripePromise ??= PK ? loadStripe(PK) : Promise.resolve(null));

const money = (n: number | string) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n));
const COUNTRIES = ["United States", "Canada", "United Kingdom", "Australia", "Bangladesh", "France", "Germany", "India", "Ireland", "Italy", "Japan", "Netherlands", "Singapore", "Spain", "Sweden", "United Arab Emirates"];
const input = "mt-1.5 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-base text-white outline-none transition placeholder:text-white/30 focus:border-violet-400/70 focus:ring-4 focus:ring-violet-500/15";
const primary = "flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-violet-500 via-pink-500 to-amber-400 py-4 font-semibold transition hover:shadow-[0_0_40px_rgba(255,92,138,.5)] disabled:cursor-not-allowed disabled:opacity-50";

const ErrorNote = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{children}</span>
  </p>
);

function PaymentForm({ order, onPaid, onBack }: { order: Order; onPaid: () => void; onBack: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  const pay = async (e: FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await stripe.confirmPayment({
        elements,
        redirect: "if_required",
        confirmParams: { return_url: `${window.location.origin}/checkout?order=${order._id}` },
      });
      if (result.error) {
        // Already paid (e.g. retry after a dropped connection): show the verified result.
        if (result.error.payment_intent?.status === "succeeded") return onPaid();
        setError(result.error.message ?? "Your payment could not be completed.");
      } else if (["succeeded", "processing"].includes(result.paymentIntent?.status ?? "")) return onPaid();
      else setError("The payment was not completed. Please try again.");
    } catch {
      setError("We lost the connection to the payment service. Please try again.");
    }
    setBusy(false);
  };

  return (
    <form onSubmit={pay} className="space-y-6">
      {!loaded && !error && <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-white/40" /></div>}
      <PaymentElement onReady={() => setLoaded(true)} onLoadError={() => setError("The secure card form couldn't load. Please go back and try again.")} options={{ layout: "tabs" }} />
      {error && <ErrorNote>{error}</ErrorNote>}
      <button disabled={!stripe || !loaded || busy} className={primary}>
        {busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Processing payment…</> : <><Lock className="h-4 w-4" /> Pay {money(order.totalPrice)}</>}
      </button>
      <button type="button" disabled={busy} onClick={onBack} className="mx-auto flex items-center gap-2 text-sm text-white/50 transition hover:text-white disabled:opacity-40">
        <ArrowLeft className="h-4 w-4" /> Edit shipping details
      </button>
    </form>
  );
}

function Confirmation({ id }: { id: string }) {
  const { authFetch } = useAuth();
  const { clear } = useCart();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const fetcher = useRef(authFetch);
  useEffect(() => { fetcher.current = authFetch; }, [authFetch]);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const data = await asJson<Order>(await fetcher.current(`/api/orders/${encodeURIComponent(id)}/pay/`, { method: "PUT" }));
        if (!live) return;
        setOrder(data);
        // Clear the bag once per order, so reopening a receipt never empties a new bag.
        if (data.isPaid && sessionStorage.getItem("pending-order") === id) {
          sessionStorage.removeItem("pending-order");
          clear();
        }
      } catch (e) {
        if (live) setError(errorText(e));
      }
    })();
    return () => { live = false; };
  }, [id, attempt, clear]);

  const retry = () => { setError(""); setOrder(null); setAttempt((a) => a + 1); };
  if (!order && !error)
    return <div role="status" className="flex flex-col items-center gap-4 py-32 text-white/60"><Loader2 className="h-7 w-7 animate-spin" />Confirming your payment…</div>;

  const refunded = order?.paymentMethod === "Stripe (refunded)";
  if (!order?.isPaid)
    return (
      <div className="glass-flat mx-auto max-w-lg space-y-5 rounded-3xl p-8 text-center">
        <AlertCircle className="mx-auto h-12 w-12 text-amber-300" />
        <h1 className="font-display text-2xl font-bold">{refunded ? "Your payment is being refunded" : "Payment not confirmed yet"}</h1>
        <p className="text-sm text-white/60">
          {refunded
            ? "An item sold out while you were paying, so we've cancelled this order and refunded the full amount to your card."
            : error || "Stripe hasn't confirmed this payment. If you completed it, check again before paying a second time."}
        </p>
        {refunded ? <Link href="/" className={primary}>Back to the shop</Link> : <button onClick={retry} className={primary}><RotateCcw className="h-4 w-4" /> Check again</button>}
      </div>
    );

  const a = order.shippingAddress;
  return (
    <div className="glass-flat mx-auto max-w-2xl rounded-3xl p-6 sm:p-10">
      <div className="text-center">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-emerald-500/15 ring-1 ring-emerald-400/30"><Check className="h-8 w-8 text-emerald-300" /></div>
        <h1 className="mt-5 font-display text-3xl font-bold">Thank you for your order</h1>
        <p className="mt-2 text-white/60">Payment received. Your order number is <span className="font-semibold text-white">#{order._id}</span>.</p>
      </div>
      <ul className="mt-8 divide-y divide-white/10 border-y border-white/10">
        {order.orderItems.map((i) => (
          <li key={i._id} className="flex items-center gap-4 py-4 text-sm">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={thumb(imageFor(i.image))} alt="" width={56} height={56} className="h-14 w-14 rounded-lg bg-white object-cover" />
            <span className="flex-1">{i.name}<span className="block text-white/50">Qty {i.qty}</span></span>
            <span className="tabular-nums">{money(Number(i.price) * i.qty)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 space-y-2 text-sm">
        <div className="flex justify-between text-white/60"><span>Shipping</span><span>{Number(order.shippingPrice) ? money(order.shippingPrice) : "Free"}</span></div>
        <div className="flex justify-between text-lg font-bold"><span>Total paid</span><span>{money(order.totalPrice)}</span></div>
      </div>
      {a && <p className="mt-6 flex gap-2 text-sm text-white/60"><Truck className="h-4 w-4 shrink-0" />{a.address}, {a.city} {a.postalCode}, {a.country}</p>}
      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        <Link href="/" className={primary}>Continue shopping</Link>
        <Link href="/account" className="flex items-center justify-center rounded-full border border-white/15 py-4 font-semibold transition hover:bg-white/10">View my orders</Link>
      </div>
    </div>
  );
}

export default function CheckoutPage() {
  const { user, ready, authFetch } = useAuth();
  const { lines, total, ready: cartReady, setOpen } = useCart();
  const router = useRouter();
  const [receipt, setReceipt] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [form, setForm] = useState<Address>({ address: "", city: "", postalCode: "", country: "United States" });
  const [session, setSession] = useState<{ bag: string; clientSecret: string; order: Order } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Runs each time the page is shown, so an old payment never reappears.
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setReceipt(new URLSearchParams(window.location.search).get("order"));
    setSession(null);
    setError("");
    setChecked(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  useEffect(() => { if (ready && !user) router.replace("/login?next=/checkout"); }, [ready, user, router]);

  // Each step starts at the top; the previous one may have been much taller.
  const step = receipt ? "receipt" : session ? "payment" : "shipping";
  const lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current !== step) window.scrollTo({ top: 0, behavior: "instant" });
    lastStep.current = step;
  }, [step]);

  // A bag change invalidates the prepared payment, so the charge always matches the bag.
  const bag = JSON.stringify(lines.map((l) => [l.id, l.qty]));
  const active = session?.bag === bag ? session : null;

  const onPaid = useCallback(() => {
    if (!session) return;
    const id = String(session.order._id);
    window.history.replaceState(null, "", `/checkout?order=${id}`);
    setReceipt(id);
  }, [session]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await authFetch("/api/orders/checkout/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: lines.map((l) => ({ id: l.id, qty: l.qty })), shippingAddress: form }),
      });
      const data = await asJson<{ clientSecret: string; order: Order }>(res);
      sessionStorage.setItem("pending-order", String(data.order._id));
      setSession({ ...data, bag });
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  };

  const field = (key: keyof Address, label: string, autoComplete: string) => (
    <label className="block text-sm text-white/70">{label}
      <input required maxLength={200} autoComplete={autoComplete} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={input} />
    </label>
  );

  let body;
  if (!ready || !user || !cartReady || !checked)
    body = <div className="flex justify-center py-32"><Loader2 className="h-6 w-6 animate-spin text-white/50" /></div>;
  else if (receipt) body = <Confirmation key={receipt} id={receipt} />;
  else if (!lines.length)
    body = (
      <div className="glass-flat mx-auto max-w-md rounded-3xl p-10 text-center">
        <h1 className="font-display text-2xl font-bold">Your bag is empty</h1>
        <p className="mb-6 mt-2 text-white/60">Add something you love and come back to check out.</p>
        <Link href="/" className={primary}>Browse products</Link>
      </div>
    );
  else {
    const order = active?.order;
    const shipping = order ? Number(order.shippingPrice) : total >= 50 ? 0 : 10;
    const grand = order ? Number(order.totalPrice) : total + shipping;
    body = (
      <>
        <div className="mb-8">
          <h1 className="font-display text-4xl font-bold">Checkout</h1>
          <ol className="mt-4 flex items-center gap-3 text-sm">
            {["Shipping", "Payment"].map((s, i) => {
              const current = (active ? 1 : 0) === i;
              return (
                <li key={s} aria-current={current ? "step" : undefined} className={`flex items-center gap-2 ${current ? "text-white" : "text-white/45"}`}>
                  {i > 0 && <span className="mr-1 h-px w-8 bg-white/20" />}
                  <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-semibold ${current ? "bg-violet-500" : "bg-white/10"}`}>
                    {i === 0 && active ? <Check className="h-3.5 w-3.5" /> : i + 1}
                  </span>
                  {s}
                </li>
              );
            })}
          </ol>
        </div>
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div className="glass-flat rounded-3xl p-6 sm:p-8">
            {active ? (
              <>
                <h2 className="mb-6 font-display text-xl font-bold">Payment</h2>
                {PK ? (
                  <Elements key={active.clientSecret} stripe={getStripe()}
                    options={{ clientSecret: active.clientSecret, appearance: { theme: "night", variables: { colorPrimary: "#8b5cf6", colorBackground: "#15121f", borderRadius: "12px" } } }}>
                    <PaymentForm order={active.order} onPaid={onPaid} onBack={() => setSession(null)} />
                  </Elements>
                ) : <ErrorNote>Payments are not configured.</ErrorNote>}
              </>
            ) : (
              <form onSubmit={submit} className="space-y-5">
                <h2 className="font-display text-xl font-bold">Shipping address</h2>
                <p className="text-sm text-white/50">Ordering as {user.name} · {user.email}</p>
                {field("address", "Street address", "street-address")}
                <div className="grid gap-5 sm:grid-cols-2">{field("city", "City", "address-level2")}{field("postalCode", "Postal code", "postal-code")}</div>
                <label className="block text-sm text-white/70">Country
                  <select autoComplete="country-name" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} className={input}>
                    {COUNTRIES.map((c) => <option key={c} className="bg-[#15121f]">{c}</option>)}
                  </select>
                </label>
                {error && <ErrorNote>{error}</ErrorNote>}
                <button disabled={busy} className={primary}>{busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Preparing payment…</> : "Continue to payment"}</button>
              </form>
            )}
          </div>
          <aside className="glass-flat rounded-3xl p-6 lg:sticky lg:top-28">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold">Order summary</h2>
              <button onClick={() => setOpen(true)} className="text-sm text-violet-300 hover:underline">Edit bag</button>
            </div>
            <ul className="my-5 space-y-4">
              {lines.map((l) => (
                <li key={l.id} className="flex items-center gap-3 text-sm">
                  <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-white"><Image src={l.product.image} alt="" fill sizes="56px" className="object-cover" /></span>
                  <span className="min-w-0 flex-1">{l.product.name}<span className="block text-white/50">Qty {l.qty}</span></span>
                  <span className="tabular-nums">{money(l.qty * Number(order?.orderItems.find((i) => String(i.product) === l.id)?.price ?? l.product.price))}</span>
                </li>
              ))}
            </ul>
            <dl className="space-y-2 border-t border-white/10 pt-5 text-sm">
              <div className="flex justify-between text-white/60"><dt>Subtotal</dt><dd className="tabular-nums">{money(grand - shipping)}</dd></div>
              <div className="flex justify-between text-white/60"><dt>Shipping</dt><dd className="tabular-nums">{shipping ? money(shipping) : "Free"}</dd></div>
              <div className="flex justify-between border-t border-white/10 pt-4 text-lg font-bold"><dt>Total</dt><dd className="tabular-nums">{money(grand)}</dd></div>
            </dl>
            <p className="mt-5 flex items-center gap-2 text-xs text-white/50"><ShieldCheck className="h-4 w-4 text-emerald-400" /> Card details are encrypted and handled by Stripe.</p>
          </aside>
        </div>
      </>
    );
  }
  return <section className="mx-auto min-h-screen max-w-6xl px-4 pb-32 pt-32">{body}</section>;
}
