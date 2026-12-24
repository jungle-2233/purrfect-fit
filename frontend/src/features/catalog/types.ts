import type { products } from "./catalog";

export type Product = (typeof products)[number];
export type Search = { q?: string | string[]; category?: string | string[] };
