import { InputHTMLAttributes, ReactNode } from "react";
import { ArrowRight, Loader2 } from "lucide-react";

/** The glass card and controls shared by every sign-in related page. */

export default function AuthCard({ title, text, children, footer }: { title: string; text?: ReactNode; children?: ReactNode; footer?: ReactNode }) {
  return (
    <section className="flex min-h-screen items-center justify-center px-4 pb-16 pt-32">
      <div className="enter-calm glass-flat w-full max-w-md rounded-[2rem] p-8">
        <h1 className="font-display text-3xl font-bold">{title}</h1>
        {text && <p className="mt-2 text-sm leading-relaxed text-white/50">{text}</p>}
        {children}
        {footer && <div className="mt-6 text-center text-sm text-white/50">{footer}</div>}
      </div>
    </section>
  );
}

export const inputClass = "w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm outline-none transition placeholder:text-white/30 focus:border-pink-400/60 focus:bg-white/10";
export const linkClass = "font-semibold text-pink-300 hover:underline underline-offset-4";
export const primaryClass = "group flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-violet-500 via-pink-500 to-amber-400 py-3.5 font-semibold transition hover:shadow-[0_0_40px_rgba(255,92,138,.6)] disabled:opacity-60";

export function Field(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input required aria-label={props.placeholder} {...props} className={inputClass} />;
}

export function Submit({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button disabled={busy} className={primaryClass}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <>{children} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" /></>}
    </button>
  );
}

export function Note({ ok, children }: { ok?: boolean; children: ReactNode }) {
  if (!children) return null;
  return <p role={ok ? "status" : "alert"} className={`rounded-xl px-4 py-2 text-sm ${ok ? "bg-emerald-500/10 text-emerald-300" : "bg-pink-500/10 text-pink-300"}`}>{children}</p>;
}
