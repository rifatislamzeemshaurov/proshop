import type { Metadata } from "next";
import { Geist, Syne } from "next/font/google";
import "./globals.css";
import { CartProvider } from "@/lib/cart";
import { CatalogProvider } from "@/lib/catalog";
import { AuthProvider } from "@/lib/auth";
import { SavedProvider } from "@/lib/saved";
import Effects from "@/components/Effects";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import Overlays from "@/components/Overlays";

const geist = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const syne = Syne({ variable: "--font-display", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "ProShop — Future of Tech",
  description: "Premium tech, delivered with style.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-lite may be set by the script below before React starts.
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        {/* Machines without graphics acceleration start in the light version of the effects (see Effects.tsx). */}
        <script dangerouslySetInnerHTML={{ __html: `try{localStorage.getItem("fx")==="lite"&&document.documentElement.setAttribute("data-lite","")}catch(e){}` }} />
      </head>
      <body className={`${geist.variable} ${syne.variable} antialiased noise`}>
        <noscript><style>{".reveal{opacity:1!important}.reveal-bar{transform:none!important}"}</style></noscript>
        <AuthProvider>
          <CatalogProvider>
            <CartProvider>
              <SavedProvider>
                <Navbar />
                <main>{children}</main>
                <Footer />
                <Overlays />
              </SavedProvider>
            </CartProvider>
          </CatalogProvider>
        </AuthProvider>
        <Effects />
      </body>
    </html>
  );
}
