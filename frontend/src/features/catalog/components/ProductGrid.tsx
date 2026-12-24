import Image from "next/image";
import Link from "next/link";
import type { Product } from "../types";

export function ProductGrid({ items }: { items: Product[] }) {
  return (
    <div className={`grid grid-cols-2 gap-4 md:grid-cols-3 ${items.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
      {items.map(item => (
        <Link key={item.productId} href={`/products/${item.productId}`}
          className="group overflow-hidden rounded-2xl border border-surface-border bg-white transition hover:shadow-lg">
          <div className="relative aspect-[3/2] overflow-hidden bg-surface">
            <Image src={item.imageUrl} alt="" fill sizes="(min-width:1024px) 300px, 50vw"
              className={`transition group-hover:scale-105 ${item.imageFit === "contain" ? "object-contain" : "object-cover"}`} />
          </div>
          <div className="space-y-1 p-4">
            <p className="text-xs text-foreground-muted">{item.category} · {item.brand}</p>
            <p className="text-sm font-bold">{item.name}</p>
            <p className="font-black">{item.price}</p>
          </div>
        </Link>
      ))}
    </div>
  );
}
