export default function Footer() {
  return (
    <footer className="relative mt-32 overflow-hidden border-t border-white/10 px-6 pb-10 pt-20">
      <div className="mx-auto max-w-6xl">
        <div className="grid gap-10 md:grid-cols-4">
          <div className="md:col-span-2">
            <h3 className="font-display text-3xl font-bold">Stay in the loop.</h3>
            <p className="mt-2 text-white/50">Drops, deals and dispatches. No spam, ever.</p>
            <form className="mt-6 flex max-w-md gap-2">
              <input type="email" aria-label="Newsletter email" placeholder="you@email.com" className="glass-flat min-w-0 flex-1 rounded-full px-5 py-3 text-sm outline-none placeholder:text-white/30 focus:border-violet-400" />
              <button type="button" className="rounded-full bg-white px-6 text-sm font-semibold text-black">Join</button>
            </form>
          </div>
          {[["Shop", ["Audio", "Phones", "Gaming", "Cameras"]], ["Company", ["About", "Careers", "Press", "Support"]]].map(([t, items]) => (
            <div key={t as string}>
              <h4 className="mb-4 text-sm uppercase tracking-widest text-white/40">{t as string}</h4>
              <ul className="space-y-2 text-white/70">{(items as string[]).map((i) => <li key={i} className="cursor-pointer hover:text-white">{i}</li>)}</ul>
            </div>
          ))}
        </div>
        {/* 8.3 is how many times wider than tall the word is, so it always just fits */}
        <p aria-hidden className="font-display mt-20 select-none text-center text-[calc(min(100vw-3rem,72rem)/8.3)] font-extrabold leading-none tracking-tighter text-white/[.04]">PROSHOP</p>
        <p className="text-center text-xs text-white/30">© 2026 ProShop. Crafted for the future.</p>
      </div>
    </footer>
  );
}
