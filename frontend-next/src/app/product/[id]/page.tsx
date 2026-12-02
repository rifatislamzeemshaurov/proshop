import ProductPage from "@/components/ProductDetail";
import { getProduct, products } from "@/lib/products";

type Props = { params: Promise<{ id: string }> };

/** One ready-made page per starter product, plus "_" for anything added later (see ProductLink). */
export const generateStaticParams = () => [...products.map((p) => ({ id: p.id })), { id: "_" }];

export async function generateMetadata({ params }: Props) {
  const p = getProduct((await params).id);
  return p ? { title: `${p.name} — ProShop`, description: p.tagline } : {};
}

export default async function Page({ params }: Props) {
  return <ProductPage id={(await params).id} />;
}
