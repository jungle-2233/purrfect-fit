import Image from "next/image";
import Link from "next/link";
import { AddToCartButton } from "@/components/AddToCartButton";
import { type Alternative, cardReasons } from "../alternatives";
import { mainIngredients } from "../productInfo";
import type { Product } from "../types";

const button = "block w-full cursor-pointer rounded-xl border border-safe/20 bg-safe-soft px-3 py-3 text-center text-sm font-bold text-safe hover:border-safe";
const fit = (item: Product) => (item.imageFit === "contain" ? "object-contain" : "object-cover");

/** 원래 사던 상품은 비교 기준이라 한 줄로만 보여 준다. */
export function OriginalProduct({ item }: { item: Product }) {
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-surface-border p-4">
      <Image src={item.imageUrl} alt="" width={56} height={56} className={`size-14 shrink-0 rounded-lg bg-[#f7f6f5] ${fit(item)} ${item.soldOut ? "opacity-50" : ""}`} />
      <div className="min-w-0 flex-1 text-sm">
        <Link href={`/products/${item.productId}`} className="font-bold hover:underline">{item.name}</Link>
        <p className="mt-0.5 text-foreground-muted">{[item.price, ...mainIngredients(item.productId)].join(" · ")}</p>
      </div>
      <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${item.soldOut ? "bg-danger-soft text-danger" : "bg-surface-muted"}`}>
        {item.soldOut ? "품절" : "지금 보는 상품"}
      </span>
    </div>
  );
}

function AlternativeCard({ original, choice, pickedFor }: { original: Product; choice: Alternative; pickedFor?: string }) {
  const { item } = choice;
  const detail = `/products/${item.productId}`;
  // 사이즈가 있는 상품은 잘못된 사이즈를 담지 않게 상세에서 고르게 한다.
  const needsChoice = item.choices.length > 1;

  return (
    <li className={`flex flex-col rounded-2xl border p-5 ${pickedFor ? "border-safe" : "border-surface-border"}`}>
      <div className="relative h-40 overflow-hidden rounded-xl bg-[#f7f6f5]">
        <Image src={item.imageUrl} alt="" fill sizes="(min-width:640px) 480px, 100vw" className={fit(item)} />
        {pickedFor && <span className="absolute top-3 left-3 rounded-full bg-safe px-3 py-1 text-xs font-bold text-white">{pickedFor} 추천</span>}
      </div>
      <h2 className="mt-4 font-bold">{item.name}</h2>
      <p className="mt-1 text-lg font-black">{item.price}</p>
      <ul className="mt-3 mb-5 grid gap-1 text-sm">
        {cardReasons(original, choice).map(({ good, text }) => (
          <li key={text} className={good ? "text-safe" : "font-bold text-warn"}><span aria-hidden="true">{good ? "✓" : "!"}</span> {text}</li>
        ))}
      </ul>
      <div className="mt-auto">
        {needsChoice ? (
          <Link href={detail} aria-label={`${item.name} 상세에서 옵션 고르기`} className={button}>상세에서 옵션 고르기</Link>
        ) : (
          <>
            <AddToCartButton productId={item.productId} option={item.selected} name={item.name} label="담기" className={button} />
            <Link href={detail} aria-label={`${item.name} 상세 보기`} className="mt-1 block py-2.5 text-center text-sm text-foreground-muted underline underline-offset-4 hover:text-safe">상세 보기</Link>
          </>
        )}
      </div>
    </li>
  );
}

export function AlternativeCards({ original, choices, dogName }: { original: Product; choices: Alternative[]; dogName?: string }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {choices.map((choice, index) => (
        <AlternativeCard key={choice.item.productId} original={original} choice={choice} pickedFor={index === 0 && choice.fit?.recommended ? dogName : undefined} />
      ))}
    </ul>
  );
}
