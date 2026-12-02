"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useCart } from "@/lib/cart";
import AdvisorLauncher from "./AdvisorLauncher";

// Downloaded the first time it is needed, so it never slows the first page down.
const CartDrawer = dynamic(() => import("./CartDrawer"), { ssr: false });

export default function Overlays() {
  const { open } = useCart();
  const [used, setUsed] = useState(open);
  if (open && !used) setUsed(true);
  return (
    <>
      {used && <CartDrawer />}
      <AdvisorLauncher />
    </>
  );
}
