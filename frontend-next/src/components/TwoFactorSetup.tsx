"use client";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Download, Loader2, ShieldCheck } from "lucide-react";
import { asJson, errorText } from "@/lib/api";
import { Session, useAuth } from "@/lib/auth";

/**
 * Admin work needs two-step sign-in. An admin whose session hasn't passed it sees this
 * instead of the dashboard: scan a QR code, confirm with a code and the password, then
 * keep the recovery codes.
 */

const input = "w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-base text-white outline-none transition placeholder:text-white/30 focus:border-violet-400/70 focus:ring-4 focus:ring-violet-500/15";
const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold transition hover:bg-violet-500 disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 px-4 py-2.5 text-sm transition hover:bg-white/10 disabled:opacity-50";
const Problem = ({ text }: { text: string }) => (text ? <p role="alert" className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{text}</p> : null);

type Setup = { secret: string; qr: string };

/** Ten single-use codes, with ways to keep them. */
export function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = `ProShop admin recovery codes\nEach code works once, in place of an authenticator code.\n\n${codes.join("\n")}\n`;
  const copy = async () => {
    await navigator.clipboard.writeText(text).then(() => setCopied(true), () => {});
  };
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = "proshop-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="space-y-4">
      <ul className="grid grid-cols-2 gap-2 rounded-xl bg-black/30 p-4 font-mono text-sm tracking-wider">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={copy} className={secondary}>{copied ? <Check className="h-4 w-4 text-emerald-300" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy"}</button>
        <button type="button" onClick={download} className={secondary}><Download className="h-4 w-4" /> Download</button>
      </div>
    </div>
  );
}

export default function TwoFactorSetup() {
  const { user, authFetch, adopt, logout } = useAuth();
  const router = useRouter();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [done, setDone] = useState<{ session: Session; codes: string[] } | null>(null);
  const [alreadyOn, setAlreadyOn] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const send = async <T,>(path: string, body: object = {}) =>
    asJson<T>(await authFetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

  const start = async () => {
    setBusy(true);
    setError("");
    try {
      setSetup(await send<Setup>("/api/users/two-factor/setup/"));
    } catch (e) {
      if ((e as { code?: string }).code === "two_factor_on") setAlreadyOn(true);
      else setError(errorText(e));
    }
    setBusy(false);
  };

  const enable = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { recoveryCodes, ...session } = await send<Session & { recoveryCodes: string[] }>("/api/users/two-factor/enable/", { code, password });
      setPassword("");
      setDone({ session, codes: recoveryCodes });
    } catch (err) {
      setError(errorText(err));
      if ((err as { code?: string }).code === "no_setup") setSetup(null);
      setCode("");
    }
    setBusy(false);
  };

  const signOutAndIn = async () => {
    await logout();
    router.replace("/login?next=/admin");
  };

  return (
    <section className="flex min-h-screen items-center justify-center px-4 pb-16 pt-32">
      <div className="enter-calm glass-flat w-full max-w-lg space-y-6 rounded-[2rem] p-8">
        <div>
          <ShieldCheck className="h-10 w-10 text-emerald-300" />
          <h1 className="mt-4 font-display text-3xl font-bold">{done ? "Save your recovery codes" : "Two-step sign-in"}</h1>
          <p className="mt-2 text-sm leading-relaxed text-white/60">
            {done
              ? "Each code lets you in once if you lose your phone. Keep them somewhere safe, like a password manager. They won't be shown again."
              : alreadyOn
                ? "Two-step sign-in is already on for this account. Sign out, then sign in again with your authenticator code."
                : `The admin dashboard needs a code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Authy...) as well as the password for ${user?.email}.`}
          </p>
        </div>

        {done ? (
          <>
            <RecoveryCodes codes={done.codes} />
            <label className="flex items-center gap-3 text-sm text-white/70">
              <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="h-4 w-4 accent-violet-500" />
              I have saved my recovery codes
            </label>
            <button disabled={!saved} onClick={() => adopt(done.session)} className={`${primary} w-full`}>Continue to the dashboard</button>
          </>
        ) : alreadyOn ? (
          <button onClick={signOutAndIn} className={`${primary} w-full`}>Sign out and sign in again</button>
        ) : !setup ? (
          <>
            <Problem text={error} />
            <button disabled={busy} onClick={start} className={`${primary} w-full`}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Set up two-step sign-in</button>
          </>
        ) : (
          <form onSubmit={enable} className="space-y-5">
            <ol className="space-y-5 text-sm text-white/70">
              <li>
                <p><span className="font-semibold text-white">1.</span> Scan this QR code with your authenticator app.</p>
                <div className="mt-3 flex flex-wrap items-center gap-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={setup.qr} alt="QR code for your authenticator app" width={180} height={180} className="rounded-xl bg-white p-1" />
                  <p className="min-w-0 flex-1 text-xs text-white/50">
                    Can&apos;t scan it? Add an account by hand with this key:
                    <span className="mt-1 block select-all break-all font-mono text-sm tracking-wider text-white">{setup.secret.match(/.{1,4}/g)?.join(" ")}</span>
                  </p>
                </div>
              </li>
              <li className="space-y-2">
                <p><span className="font-semibold text-white">2.</span> Enter the 6-digit code it shows, and your password.</p>
                <input required className={input} placeholder="6-digit code" aria-label="6-digit code" autoComplete="one-time-code" inputMode="numeric" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />
                <input required type="password" className={input} placeholder="Password" aria-label="Password" autoComplete="current-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
              </li>
            </ol>
            <Problem text={error} />
            <button disabled={busy} className={`${primary} w-full`}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Turn on two-step sign-in</button>
          </form>
        )}
      </div>
    </section>
  );
}
