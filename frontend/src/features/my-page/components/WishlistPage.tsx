"use client";

import Image from "next/image";
import Link from "next/link";
import { useWishedProducts, useWishlist } from "@/entities/product/useWishlist";
import { MyPageFrame } from "./MyPageFrame";

type WishedProduct = NonNullable<ReturnType<typeof useWishedProducts>>[number];

function WishCard({ product }: { product: WishedProduct }) {
  const { toggle } = useWishlist(product.productId);

  return (
    <li className="flex min-w-0 flex-col">
      <Link href={`/products/${product.productId}`} className="group block flex-1">
        <div className="relative aspect-square overflow-hidden rounded-xl border border-(--line) bg-(--field)">
          <Image
            src={product.imageUrl}
            alt=""
            fill
            sizes="(min-width: 768px) 260px, 45vw"
            className={product.imageFit === "contain" ? "object-contain p-3" : "object-cover"}
          />
        </div>
        <p className="mt-3 text-xs font-bold text-(--sub)">{product.brand}</p>
        <p className="mt-0.5 text-sm font-bold group-hover:underline">{product.name}</p>
        <p className="mt-1 text-base font-bold">{product.price}</p>
      </Link>
      <button
        type="button"
        aria-label={`${product.name} 찜 해제`}
        onClick={toggle}
        className="mt-3 h-10 cursor-pointer rounded-[10px] border border-(--line) text-[13px] font-bold hover:border-(--brand)"
      >
        찜 해제
      </button>
    </li>
  );
}

export function WishlistPage() {
  const wished = useWishedProducts();

  return (
    <MyPageFrame title="찜한 상품">
      <section aria-label="찜한 상품 목록" className="rounded-2xl border border-(--line) bg-white px-5 py-5 sm:px-7">
        <h2 aria-live="polite" className="border-b-2 border-(--brand) pb-3 text-lg font-bold">
          전체 {wished?.length}
        </h2>
        {!wished ? (
          <p role="status" className="py-16 text-center text-sm">찜한 상품을 불러오는 중이에요.</p>
        ) : wished.length ? (
          <ul className="grid grid-cols-2 gap-x-4 gap-y-8 py-6 md:grid-cols-3">
            {wished.map((product) => (
              <WishCard key={product.productId} product={product} />
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <p className="text-lg font-bold">아직 찜한 상품이 없어요</p>
            <p className="text-sm text-(--sub)">마음에 드는 상품의 하트를 누르면 여기에 모여요.</p>
            <Link href="/products" className="mt-2 rounded-[14px] bg-(--brand) px-5 py-3 text-sm font-bold text-white">
              상품 둘러보기
            </Link>
          </div>
        )}
      </section>
    </MyPageFrame>
  );
}
