"use client";
import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import AuthCard, { Field, linkClass, Note, primaryClass, Submit } from "@/components/AuthCard";
import { asJson, errorText } from "@/lib/api";
import { post } from "@/lib/auth";
import { onAnotherLink, takeLinkToken } from "@/lib/link-token";

type Step = "checking" | "form" | "invalid" | "done";

export default function ResetPasswordPage() {
  const token = useRef("");
  const [step, setStep] = useState<Step>("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(onAnotherLink, []);
  useEffect(() => {
    token.current ||= takeLinkToken();
    const check = token.current ? post("/api/users/password/check/", { token: token.current }).then(asJson) : Promise.reject(new Error());
    // A network problem is not the link's fault: show the form and let submitting report it.
    check.then(() => setStep("form"), (e) => setStep(e instanceof TypeError ? "form" : "invalid"));
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (password !== confirm) return setError("Passwords do not match.");
    setBusy(true);
    try {
      await asJson(await post("/api/users/password/reset/", { token: token.current, password }));
      setStep("done");
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  };

  if (step === "checking")
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-white/50" /></div>;
  if (step === "invalid")
    return (
      <AuthCard title="This link has expired" text="Reset links work once, for 30 minutes. You can request a fresh one any time.">
        <Link href="/forgot-password" className={`${primaryClass} mt-8`}>Send a new link</Link>
      </AuthCard>
    );
  if (step === "done")
    return (
      <AuthCard title="Password changed" text="You can now sign in with your new password. For your safety, every device has been signed out.">
        <Link href="/login" className={`${primaryClass} mt-8`}>Sign in</Link>
      </AuthCard>
    );
  return (
    <AuthCard title="Choose a new password" text="At least 8 characters, and nothing too common." footer={<Link href="/login" className={linkClass}>Back to sign in</Link>}>
      <form onSubmit={submit} className="mt-8 space-y-4">
        <Field type="password" placeholder="New password" autoComplete="new-password" minLength={8} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
        <Field type="password" placeholder="Confirm password" autoComplete="new-password" maxLength={128} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <Note>{error}</Note>
        <Submit busy={busy}>Change password</Submit>
      </form>
    </AuthCard>
  );
}
