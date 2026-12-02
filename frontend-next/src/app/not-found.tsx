import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="font-display text-gradient text-8xl font-extrabold">404</p>
      <h1 className="font-display text-3xl font-bold">Page not found</h1>
      <Link href="/" className="text-violet-300 hover:underline">Back to the shop</Link>
    </div>
  );
}
