import Image from "next/image";
import Link from "next/link";
import type { ComponentType, ReactNode } from "react";
import { AssetImage } from "@/components/AssetImage";
import { ScrollList } from "@/components/ScrollList";
import { won } from "@/entities/cart/cart";
import type { Receipt } from "@/entities/order/storage";
import { productImage } from "@/entities/product/api";
import { withParticle } from "@/lib/particle";
import { estimatedArrival, receiptDetail, receiptDog } from "../receiptProducts";
import { card, cardTitle, cta } from "./styles";

/** 주문한 옷을 입은 3D 강아지. 다른 기능의 화면이라 app의 페이지에서 넘겨받는다. */
export type OrderedDogView = ComponentType<{ items: Receipt["items"]; fallback: ReactNode }>;

type Props = { receipt: Receipt; dogName: string; showHistory: () => void; OrderedDog: OrderedDogView };

export function OrderComplete({ receipt, dogName, showHistory, OrderedDog }: Props) {
  const { items, checkout, orderCode, total } = receipt;
  const dog = receiptDog(items);
  const arrival = estimatedArrival(receipt.createdAt);
  const delivery = checkout?.delivery;
  const rows = [
    ["주문 번호", orderCode],
    ["받는 분", delivery?.recipient],
    ["배송지", delivery && [delivery.address, delivery.detail].filter(Boolean).join(", ")],
    ["요청사항", checkout?.request],
  ].filter(([, value]) => value);

  return (
    <section className="grid items-center gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_minmax(0,1fr)] lg:gap-10">
      <div role="status">
        <p className="inline-flex min-h-9 items-center gap-2 rounded-full bg-white pr-4 pl-1.5 text-sm font-bold text-brand">
          <span className="grid size-6 place-items-center rounded-full bg-brand">
            <Image src="/order/check.svg" width={14} height={14} alt="" />
          </span>
          테스트 결제 완료
        </p>
        <h1 className="mt-[18px] text-[28px] leading-[1.32] font-bold tracking-[-0.03em] sm:text-[32px]">
          주문이 완료됐어요.
          {arrival && <><br />{arrival}에<br />{withParticle(dogName, "을", "를")} 만나러 갈게요.</>}
        </h1>
        <dl className="mt-6 space-y-2 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex gap-4">
              <dt className="w-16 shrink-0 text-foreground-muted">{label}</dt>
              <dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="h-[380px] min-w-0 sm:h-[480px]">
        <OrderedDog items={items} fallback={
          <Image src={dog.src} alt={dog.alt} width={292} height={392}
            className="absolute inset-x-0 bottom-7 mx-auto h-[calc(100%-28px)] w-auto object-contain" />
        } />
      </div>

      <div className="min-w-0 space-y-3 lg:flex lg:max-h-[max(480px,calc(100dvh-148px))] lg:flex-col">
        <section className={`${card} sm:p-6 lg:flex lg:min-h-0 lg:flex-col`}>
          <h2 className={cardTitle}>{dogName}에게 갈 상품</h2>
          <ScrollList tabIndex={0} aria-label="주문한 상품" className="mt-1 divide-y divide-surface-border">
            {items.map(item => (
              <li key={item.productId + ":" + (item.optionId ?? item.option)} className="flex items-center gap-3.5 py-3">
                <AssetImage src={productImage({ productId: item.productId, imageUrl: item.imageUrl ?? "" })} alt=""
                  className={`size-[60px] shrink-0 rounded-[15px] bg-surface ${item.imageFit === "contain" ? "object-contain" : "object-cover"}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] leading-[1.4] font-bold text-balance [overflow-wrap:anywhere]">{item.name}</p>
                  <p className="mt-0.5 flex items-baseline justify-between gap-2 text-sm text-foreground-muted">
                    {receiptDetail(item)}
                    <strong className="text-[15px] whitespace-nowrap text-foreground tabular-nums">{won(item.unitPrice * item.quantity)}</strong>
                  </p>
                </div>
              </li>
            ))}
          </ScrollList>
          <p className="flex items-center justify-between gap-3 border-t border-surface-border pt-4">
            <span className="text-[15px] font-bold">결제 금액</span>
            <strong className="text-2xl font-extrabold tracking-[-0.02em] tabular-nums">{won(total)}</strong>
          </p>
        </section>
        <Link href="/pet-agent" className={`${cta} bg-brand text-white hover:bg-brand-hover`}>{dogName} 화면으로</Link>
        <button type="button" onClick={showHistory} className={`${cta} bg-white text-brand hover:bg-surface`}>구매 기록 보기</button>
      </div>
    </section>
  );
}
