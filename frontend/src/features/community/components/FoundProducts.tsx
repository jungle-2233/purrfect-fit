import Link from "next/link";
import type { PhotoPost } from "../types";

const SHOWN = 3;

/** 찾은 글에 나온 상품. 같은 상품은 한 번만, 판매 중인 것만 보여 준다. */
export function FoundProducts({ posts, onLeave }: { posts: PhotoPost[]; onLeave: (postId: string) => void }) {
  const products = new Map<string, { name: string; petName: string; postId: string }>();
  for (const { postId, petName, products: tagged } of posts) {
    for (const { productId, name, isActive } of tagged) {
      if (isActive && !products.has(productId) && products.size < SHOWN) products.set(productId, { name, petName, postId });
    }
  }
  if (products.size === 0) return null;
  return (
    <section aria-label="찾은 글에 나온 상품" className="rounded-[22px] bg-white px-[22px] pt-[22px] pb-2">
      <h2 className="text-[18px] font-bold tracking-[-0.02em]">이 사진들에 나온 상품</h2>
      <ul className="mt-3.5">
        {[...products].map(([productId, { name, petName, postId }]) => (
          <li key={productId} className="border-t border-surface-border">
            <Link href={`/products/${productId}`} onClick={() => onLeave(postId)} className="flex min-h-[60px] items-center gap-3 py-2 hover:underline">
              <span className="min-w-0 flex-1 leading-[1.35]">
                <b className="line-clamp-2 text-[15px] break-keep">{name}</b>
                <span className="block truncate text-[13px] text-foreground-muted">{petName}의 글에 나왔어요</span>
              </span>
              <span className="shrink-0 text-[14px] font-bold text-brand">상품 보기 ›</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
