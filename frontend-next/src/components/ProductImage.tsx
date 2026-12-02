import Image, { type ImageProps } from "next/image";

/** Bundled photos come in many sizes; uploaded ones are already one compact file. */
export default function ProductImage({ alt, ...p }: ImageProps) {
  return <Image {...p} alt={alt} unoptimized={typeof p.src === "string" && !p.src.startsWith("/img/")} />;
}
