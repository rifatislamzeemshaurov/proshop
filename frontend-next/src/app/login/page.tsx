"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { MailCheck } from "lucide-react";
import AuthCard, { Field, linkClass, Note, Submit } from "@/components/AuthCard";
import ResendActivation from "@/components/ResendActivation";
import { errorText } from "@/lib/api";
import { safeNext, useAuth } from "@/lib/auth";

export default function LoginPage() {
  const { user, ready, login, confirmCode, register } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register" | "sent" | "code">("login");
  const [ticket, setTicket] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [inactive, setInactive] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (ready && user) router.replace(safeNext() || (user.isAdmin ? "/admin" : "/account"));
  }, [ready, user, router]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setInactive(false);
    if (mode === "register" && password !== confirm) return setError("Passwords do not match.");
    setBusy(true);
    try {
      if (mode === "code") await confirmCode(ticket, code);
      else if (mode === "login") {
        const halfway = await login(email, password);
        if (halfway) {
          setTicket(halfway.ticket);
          setPassword("");
          setMode("code");
        }
      } else {
        await register(name, email, password);
        setPassword("");
        setConfirm("");
        setMode("sent");
      }
    } catch (err) {
      const reason = (err as { code?: string }).code;
      setError(errorText(err));
      setInactive(reason === "inactive");
      if (reason === "ticket_expired") { setMode("login"); setCode(""); }
      if (mode === "code") setCode("");
    }
    setBusy(false);
  };

  const swap = (to: "login" | "register") => { setMode(to); setError(""); setInactive(false); setCode(""); };

  if (mode === "code")
    return (
      <AuthCard
        title="Two-step sign-in"
        text="Enter the 6-digit code from your authenticator app. Lost your phone? Use one of your recovery codes instead."
        footer={<button onClick={() => swap("login")} className={linkClass}>Back to sign in</button>}
      >
        <form onSubmit={submit} className="mt-8 space-y-4">
          <Field placeholder="Authenticator code" autoComplete="one-time-code" autoFocus maxLength={20} autoCapitalize="none" spellCheck={false}
            value={code} onChange={(e) => setCode(e.target.value)} />
          <Note>{error}</Note>
          <Submit busy={busy}>Verify</Submit>
        </form>
      </AuthCard>
    );

  if (mode === "sent")
    return (
      <AuthCard title="Check your inbox" footer={<button onClick={() => swap("login")} className={linkClass}>Back to sign in</button>}>
        <div className="mt-6 space-y-5 text-sm leading-relaxed text-white/70">
          <MailCheck className="h-12 w-12 text-emerald-300" />
          <p>We sent a link to <span className="font-semibold text-white">{email}</span>. Open it to activate your account, then sign in.</p>
          <p className="text-white/50">The link works for 24 hours. Nothing there? Look in your spam folder.</p>
          <ResendActivation email={email} />
        </div>
      </AuthCard>
    );

  const signIn = mode === "login";
  return (
    <AuthCard
      title={signIn ? "Welcome back" : "Create account"}
      text={signIn ? "Sign in to see your orders and profile." : "Join ProShop to track orders and check out faster."}
      footer={<>{signIn ? "New to ProShop?" : "Already have an account?"}{" "}
        <button onClick={() => swap(signIn ? "register" : "login")} className={linkClass}>{signIn ? "Create an account" : "Sign in"}</button></>}
    >
      <form onSubmit={submit} className="mt-8 space-y-4">
        {!signIn && <Field placeholder="Full name" autoComplete="name" maxLength={150} value={name} onChange={(e) => setName(e.target.value)} />}
        <Field type="email" placeholder="Email" autoComplete="email" maxLength={150} value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field type="password" placeholder="Password" autoComplete={signIn ? "current-password" : "new-password"} maxLength={128} minLength={signIn ? undefined : 8} value={password} onChange={(e) => setPassword(e.target.value)} />
        {!signIn && <Field type="password" placeholder="Confirm password" autoComplete="new-password" maxLength={128} value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
        {signIn && <div className="text-right"><Link href="/forgot-password" className="text-sm text-white/50 transition hover:text-white">Forgot your password?</Link></div>}
        <Note>{error}</Note>
        {inactive && <ResendActivation email={email} />}
        <Submit busy={busy}>{signIn ? "Sign in" : "Create account"}</Submit>
      </form>
    </AuthCard>
  );
}
