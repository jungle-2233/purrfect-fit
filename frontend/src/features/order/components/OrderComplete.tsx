import Image from "next/image";
import Link from "next/link";
import { won } from "@/entities/cart/cart";
import type { Receipt } from "@/entities/order/storage";
import { estimatedArrival, receiptDog, receiptLabel, receiptProducts } from "../receiptProducts";

type Props = { receipt: Receipt; showHistory: () => void };

export function OrderComplete({ receipt, showHistory }: Props) {
  const items = receiptProducts(receipt.items);
  const dog = receiptDog(items);
  const arrival = estimatedArrival(receipt.createdAt);

  return (
    <section className="mx-auto max-w-[800px]">
      <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-surface-border bg-white p-5 sm:min-h-[130px] sm:gap-6 sm:px-7">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand sm:size-14">
          <Image src="/order/check.svg" width={28} height={28} alt="" />
        </span>
        <div className="min-w-0 flex-1 basis-44 text-sm">
          <h1 className="mb-1 text-xl font-bold sm:text-[22px]">주문이 완료됐어요</h1>
          <p className="break-all text-foreground-muted">주문 번호 {receipt.id}</p>
          {arrival && <p className="mt-1 font-bold text-brand">{arrival} 도착 예정</p>}
        </div>
        <span className="self-start rounded-full bg-[#f0dfd3] px-3 py-1.5 text-xs font-bold text-brand sm:mt-2">
          테스트 결제 완료
        </span>
      </div>

      <div className="relative mx-auto mb-10 mt-3.5 w-full max-w-[292px]">
        <Image src="/order/shadow.svg" alt="" width={330} height={72}
          className="absolute -bottom-7 left-1/2 w-[113%] max-w-none -translate-x-1/2" />
        <Image src={dog.src} alt={dog.alt} width={292} height={392} loading="eager"
          className="relative mx-auto h-auto w-full max-sm:max-w-[210px]" />
      </div>

      <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-surface-border bg-white px-3 py-3 sm:pr-5">
        <div className="flex min-w-0 flex-1 basis-56 flex-wrap items-center gap-4">
          <div className="flex flex-wrap gap-2">
            {items.map(item => item.imageUrl && (
              <span key={item.productId + ":" + (item.optionId ?? item.option)} className="relative size-12 overflow-hidden rounded-lg border border-surface-border">
                <Image unoptimized={/^https?:/.test(item.imageUrl)} src={item.imageUrl} alt="" fill sizes="48px"
                  className={item.imageFit === "contain" ? "object-contain" : "object-cover"} />
              </span>
            ))}
          </div>
          <h2 className="min-w-0 flex-1 basis-36 text-[15px] font-bold [overflow-wrap:anywhere]">
            <span className="sr-only">주문한 상품 {items.length}종 </span>
            {receipt.items.map(receiptLabel).join(" · ")}
          </h2>
        </div>
        <p className="ml-auto text-lg font-bold"><span className="sr-only">결제 금액 </span>{won(receipt.total)}</p>
      </div>

      <div className="mt-[18px] grid gap-4 text-center font-bold sm:grid-cols-2">
        <Link href="/pet-agent" className="grid min-h-14 place-items-center rounded-[18px] bg-brand text-white hover:bg-brand-hover sm:min-h-16">
          콩이 화면으로
        </Link>
        <button type="button" onClick={showHistory}
          className="min-h-14 rounded-[18px] border border-brand bg-white hover:bg-surface sm:min-h-16">
          주문 내역 보기
        </button>
      </div>
    </section>
  );
}
