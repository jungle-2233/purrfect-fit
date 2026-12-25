"use client";

import Link from "next/link";
import { AddToCartButton } from "@/components/AddToCartButton";
import { useOrders } from "@/entities/order/useOrders";
import { toDotDate } from "@/lib/date";
import { frequentPurchases, withExamples } from "../frequent";
import { findProduct } from "../productInfo";
import type { FrequentPurchase } from "../types";
import { ProductLine } from "./ProductLine";

const button = "block h-10 w-full cursor-pointer rounded-[10px] border px-4 text-[13px] leading-[38px] font-bold whitespace-nowrap";
const plain = `${button} border-(--line) bg-white hover:border-(--brand)`;
const strong = `${button} border-(--brand) bg-(--brand) text-center text-white`;

const isSoldOut = ({ productId }: FrequentPurchase) => findProduct(productId)?.soldOut ?? false;
const alternatives = (productId: string) => `/products/${productId}/alternatives`;

function SoldOutNotice({ items }: { items: FrequentPurchase[] }) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-warn-soft px-4 py-3.5">
      <div>
        <p className="text-[15px] font-bold text-warn">자주 사던 상품{items.length > 1 && ` ${items.length}개`}이 품절이에요</p>
        <p className="mt-0.5 text-[13px]">{items.map(({ productId }) => findProduct(productId)?.name).join(", ")}</p>
      </div>
      {items.length === 1 && <Link href={alternatives(items[0].productId)} className={`${strong} sm:w-auto`}>대체 상품 보기</Link>}
    </div>
  );
}

function FrequentRow({ item }: { item: FrequentPurchase }) {
  const { productId, option, times, lastOn, isExample } = item;
  const product = findProduct(productId);

  return (
    <li className="grid items-center gap-4 py-5 sm:grid-cols-[1fr_auto_132px]">
      <div className={product?.soldOut ? "opacity-70" : ""}>
        {product ? (
          <Link href={`/products/${productId}`} className="hover:underline"><ProductLine productId={productId} option={option} /></Link>
        ) : (
          <ProductLine productId={productId} option={option} />
        )}
      </div>
      <div className="text-[13px] sm:text-right">
        <p className="text-[15px] font-bold">
          {product?.soldOut && <span className="mr-2 rounded-md bg-danger-soft px-2 py-1 text-xs text-danger">품절</span>}
          {product?.price}
        </p>
        <p className="mt-1 text-(--sub)">{isExample && "예시 · "}{times}번 구매 · 최근 {toDotDate(lastOn)}</p>
      </div>
      {product?.soldOut ? (
        <Link href={alternatives(productId)} aria-label={`${product.name} 대체 상품 보기`} className={`${plain} text-center`}>대체 상품 보기</Link>
      ) : (
        product && product.unitPrice !== null && <AddToCartButton productId={productId} option={option} name={product.name} label="다시 담기" className={plain} />
      )}
    </li>
  );
}

/** 자주 구매한 상품. limit이 있으면 앞의 몇 개만 보여 주고 전체보기를 붙인다. */
export function FrequentSection({ examples, limit }: { examples: FrequentPurchase[]; limit?: number }) {
  const state = useOrders();
  const all = state.status === "ready" ? withExamples(frequentPurchases(state.orders), examples) : [];
  const soldOut = all.filter(isSoldOut);
  // 품절 상품은 전체보기를 누르지 않아도 보이게 맨 위에 둔다.
  const items = [...soldOut, ...all.filter((item) => !isSoldOut(item))];

  return (
    <section aria-labelledby="frequent-title" className="rounded-2xl border border-(--line) bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 id="frequent-title" className="text-base font-bold">{limit ? "자주 구매" : `전체 ${items.length}`}</h2>
        {limit && <Link href="/my-page/frequent" aria-label="자주 구매 전체보기" className="text-[13px] font-bold hover:underline">전체보기 ›</Link>}
      </div>
      {state.status === "loading" && <p role="status" className="py-8 text-center text-sm">구매 기록을 불러오는 중이에요.</p>}
      {state.status === "failed" && <p role="alert" className="py-8 text-center text-sm">구매 기록을 불러오지 못했어요. 새로고침해 주세요.</p>}
      {state.status === "ready" && (
        <>
          {soldOut.length > 0 && <SoldOutNotice items={soldOut} />}
          {items.length > 0 ? (
            <ul className="divide-y divide-(--line)">
              {items.slice(0, limit).map((item) => <FrequentRow key={item.productId} item={item} />)}
            </ul>
          ) : (
            <p className="py-8 text-center text-sm text-(--sub)">같은 상품을 두 번 이상 주문하면 여기에 모여요.</p>
          )}
        </>
      )}
    </section>
  );
}
