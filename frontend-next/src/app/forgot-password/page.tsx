"use client";
import Link from "next/link";
import { FormEvent, useState } from "react";
import { MailCheck } from "lucide-react";
import AuthCard, { Field, linkClass, Note, Submit } from "@/components/AuthCard";
import { asJson, errorText } from "@/lib/api";
import { post } from "@/lib/auth";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await asJson(await post("/api/users/password/forgot/", { email }));
      setSent(true);
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  };

  const back = <Link href="/login" className={linkClass}>Back to sign in</Link>;
  if (sent)
    return (
      <AuthCard title="Check your inbox" footer={back}>
        <div className="mt-6 space-y-5 text-sm leading-relaxed text-white/70">
          <MailCheck className="h-12 w-12 text-emerald-300" />
          <p>If an account uses <span className="font-semibold text-white">{email}</span>, a link to choose a new password is on its way.</p>
          <p className="text-white/50">The link works once, for 30 minutes. Nothing there? Look in your spam folder.</p>
        </div>
      </AuthCard>
    );

  return (
    <AuthCard title="Forgot your password?" text="Tell us your email and we'll send you a link to choose a new one." footer={back}>
      <form onSubmit={submit} className="mt-8 space-y-4">
        <Field type="email" placeholder="Email" autoComplete="email" maxLength={150} value={email} onChange={(e) => setEmail(e.target.value)} />
        <Note>{error}</Note>
        <Submit busy={busy}>Send the link</Submit>
      </form>
    </AuthCard>
  );
}
