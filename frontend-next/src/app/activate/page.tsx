"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BadgeCheck, Loader2 } from "lucide-react";
import AuthCard, { linkClass, primaryClass } from "@/components/AuthCard";
import { asJson, errorText } from "@/lib/api";
import { post } from "@/lib/auth";
import { onAnotherLink, takeLinkToken } from "@/lib/link-token";

/** Opened from the activation email, and from the one confirming a new address. */
export default function ActivatePage() {
  const started = useRef(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(onAnotherLink, []);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    post("/api/users/activate/", { token: takeLinkToken() })
      .then((r) => asJson<{ detail: string }>(r))
      .then((d) => setResult({ ok: true, text: d.detail }), (e) => setResult({ ok: false, text: errorText(e) }));
  }, []);

  if (!result)
    return <div role="status" className="flex min-h-screen flex-col items-center justify-center gap-4 text-white/60"><Loader2 className="h-6 w-6 animate-spin" />Confirming…</div>;
  return (
    <AuthCard title={result.ok ? "You're all set" : "That didn't work"} text={result.text}
      footer={!result.ok && <>Sign in with your password to get a new link, or <Link href="/forgot-password" className={linkClass}>reset it</Link>.</>}>
      {result.ok && <BadgeCheck className="mt-6 h-12 w-12 text-emerald-300" />}
      <Link href="/login" className={`${primaryClass} mt-8`}>Sign in</Link>
    </AuthCard>
  );
}
