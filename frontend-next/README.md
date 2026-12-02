# ProShop storefront

Next.js (App Router), React 19, Tailwind CSS 4. Built as plain static files that CloudFront serves from S3.
The design spec is in [`../frontend.md`](../frontend.md).

```bash
npm install
npm run dev      # http://localhost:3000, with /api passed to Django on :8000 and /api/chat to the advisor on :8001
npm run build    # static site in out/, each page with its own script policy
npm start        # serves out/ exactly the way AWS does (same routing function, same headers)
npm run lint
npm run images   # after adding or changing a photo in assets/products/
```

The only setting is Stripe's publishable key. `next.config.ts` reads `STRIPE_PUBLISHABLE_KEY` from the project's
`.env` (one folder up), where every key lives; nothing else from that file reaches the build. After changing
that key, restart `npm run dev`.
