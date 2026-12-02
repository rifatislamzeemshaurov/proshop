import Link from "next/link";
import type { AnchorHTMLAttributes } from "react";
import { getProduct } from "@/lib/products";

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "id"> & { id: string };

/**
 * Link to a product page. Products in the starter catalog have a page built in
 * advance and open instantly; ones an admin added later load a fresh page, which
 * CloudFront serves from the shared product shell.
 */
export default function ProductLink({ id, ...rest }: Props) {
  const href = `/product/${id}`;
  return getProduct(id) ? <Link href={href} {...rest} /> : <a href={href} {...rest} />;
}
