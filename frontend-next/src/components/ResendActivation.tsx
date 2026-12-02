"use client";
import { useState } from "react";
import { asJson, errorText } from "@/lib/api";
import { post } from "@/lib/auth";
import { linkClass, Note } from "./AuthCard";

export default function ResendActivation({ email }: { email: string }) {
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    try {
      setState({ ok: true, text: (await asJson<{ detail: string }>(await post("/api/users/activate/resend/", { email }))).detail });
    } catch (e) {
      setState({ ok: false, text: errorText(e) });
    }
    setBusy(false);
  };

  return (
    <div className="space-y-3">
      {state && <Note ok={state.ok}>{state.text}</Note>}
      {!state?.ok && <button type="button" disabled={busy} onClick={send} className={`${linkClass} text-sm disabled:opacity-60`}>{busy ? "Sending…" : "Send the link again"}</button>}
    </div>
  );
}
