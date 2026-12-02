import { Sparkles } from "lucide-react";

export default function AdvisorMark({ size = 32 }: { size?: number }) {
  return (
    <div style={{ width: size, height: size }} className="relative grid shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-violet-500 to-fuchsia-500 shadow-[inset_0_1px_0_rgba(255,255,255,.35),0_4px_14px_-4px_rgba(139,92,246,.7)]">
      <Sparkles style={{ width: size * 0.5, height: size * 0.5 }} className="text-white" strokeWidth={2.2} />
    </div>
  );
}
