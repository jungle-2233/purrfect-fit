"use client";

import Image from "next/image";
import Link from "next/link";
import { HeartIcon } from "@/components/HeartIcon";
import { productImage, type ProductSummary } from "@/entities/product/api";
import { useWishlist } from "@/entities/product/useWishlist";
import { won } from "@/entities/cart/cart";

function CatalogCard({ product }: { product: ProductSummary }) {
  const { liked, toggle } = useWishlist(product.productId);
  return (
    <article className="relative min-w-0">
      <Link href={`/products/${product.productId}`} className="group block">
        <div className="relative aspect-square overflow-hidden rounded-xl bg-surface">
          <Image fill unoptimized src={productImage(product)} alt="" sizes="(max-width:768px) 45vw, 300px"
            className="object-contain transition-transform group-hover:scale-105" />
          {product.isSoldOut && <span className="absolute bottom-3 left-3 rounded bg-black/75 px-3 py-1 text-sm text-white">품절</span>}
        </div>
        <p className="mt-3 text-xs text-foreground-muted">{product.brand}</p>
        <h2 className="mt-1 font-medium group-hover:underline">{product.name}</h2>
        <p className="mt-1 text-lg font-bold">{won(product.price)}</p>
        {product.reviewCount > 0 && (
          <p className="mt-1 text-xs text-foreground-muted">
            {product.ratingAverage !== null && <><span aria-hidden="true" className="text-amber-600">★</span> <span className="sr-only">별점 </span>{product.ratingAverage.toFixed(1)} · </>}
            후기 {product.reviewCount}
          </p>
        )}
      </Link>
      <button type="button" onClick={toggle} aria-pressed={liked} aria-label={product.name + " 찜하기"}
        className="absolute right-2 top-2 rounded-full bg-white/90 p-2 shadow-sm">
        <HeartIcon filled={liked} />
      </button>
    </article>
  );
}

export function CatalogItems({ items }: { items: ProductSummary[] }) {
  return <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-9 md:grid-cols-4 lg:gap-x-5">
    {items.map(product => <CatalogCard key={product.productId} product={product} />)}
  </div>;
}
