import { photos } from "./photos";
import { Product, getProduct } from "./products";

// The API lives on the same address as the site: CloudFront routes /api to it on
// AWS, and next.config.ts does the same in development.

export type ApiProduct = {
  _id: number;
  name: string;
  image: string | null;
  brand: string;
  category: string;
  description: string;
  price: string;
  countInStock: number;
  rating: string;
  numReviews: number;
};

export type Review = {
  _id: number;
  name: string;
  rating: number;
  title: string;
  comment: string;
  verified: boolean;
  helpful: number;
  createdAt: string;
};

export type ProductPage = { products: ApiProduct[]; page: number; pages: number };

/** GET /api/products/<id>/reviews/?page= : a few reviews at a time, newest first, with the summary of all of them. */
export type ReviewPage = { reviews: Review[]; page: number; pages: number; count: number; average: number; ratings: Record<string, number> };

/** What to show when the network itself fails (fetch rejects with TypeError). */
export const OFFLINE = "We can't reach the store right now. Please check your connection and try again.";
export const errorText = (e: unknown) => (e instanceof TypeError ? OFFLINE : (e as Error).message);

/** The JSON body, or an Error carrying the server's own explanation. */
export async function asJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.detail || "Something went wrong. Please try again."), { status: res.status, code: data.code });
  return data;
}

const getJson = async <T,>(path: string, signal?: AbortSignal) => asJson<T>(await fetch(path, { signal }));

/** Django's paginated endpoint: GET /api/products/?keyword=&category=&page= (5 per page). */
export function fetchProducts(keyword: string, page: number, signal?: AbortSignal, category = "All") {
  const qs = new URLSearchParams({ keyword, page: String(page) });
  if (category !== "All") qs.set("category", category);
  return getJson<ProductPage>(`/api/products/?${qs}`, signal);
}

/** ["Audio", "Gaming", ...] */
export const fetchCategories = () => getJson<string[]>("/api/products/categories/");

/** The whole catalog. */
export const fetchAllProducts = () => getJson<ApiProduct[]>("/api/products/all/");

/** "/images/camera_DeAtR52.jpg" -> "camera" */
const stem = (src: string) => src.split("/").pop()!.replace(/(_[A-Za-z0-9]{7})?\.\w+$/, "");

/** The optimised bundled version of a photo if there is one, otherwise the uploaded file itself. */
export function imageFor(src: string | null | undefined) {
  if (!src) return "/images/placeholder.png";
  const name = stem(src);
  return name in photos ? `/img/${photos[name as keyof typeof photos]}` : src;
}

/** Live data comes from the API; the bundled product only adds its tagline and accent. */
export function toProduct(p: ApiProduct): Product {
  const local = getProduct(String(p._id));
  return {
    id: String(p._id),
    name: p.name,
    tagline: local?.tagline ?? p.brand,
    image: imageFor(p.image),
    description: p.description,
    brand: p.brand,
    category: p.category,
    price: Number(p.price),
    countInStock: p.countInStock,
    rating: Number(p.rating),
    numReviews: p.numReviews,
    accent: local?.accent ?? "#7c5cff",
  };
}
