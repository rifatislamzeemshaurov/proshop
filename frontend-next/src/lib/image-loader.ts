/** Bundled photos exist in every size (see scripts/images.mjs). Uploaded ones come as a single file. */
export default function imageLoader({ src, width }: { src: string; width: number }) {
  return src.startsWith("/img/") ? `${src}-${width}.webp` : src;
}

/** A small version for plain <img> thumbnails. */
export const thumb = (src: string) => imageLoader({ src, width: 128 });
