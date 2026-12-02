import type { Metadata } from "next";
import SavedList from "@/components/SavedList";

export const metadata: Metadata = { title: "Saved for later — ProShop" };

export default function SavedPage() {
  return <SavedList />;
}
