"use client";

import { useEffect, useRef, useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { fetchTaggable } from "../api";
import { useList } from "../hooks/useList";
import type { Purchase } from "../types";
import { mainButton } from "./styles";

type Props = { current: Purchase | null; onPick: (purchase: Purchase | null) => void };

/** 배송이 끝난 구매 상품 가운데 사진 속 상품을 하나 고르는 칸. 글쓰기 창의 오른쪽 칸을 대신한다. */
export function TagPanel({ current, onPick }: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  const { items, isFailed } = useList(fetchTaggable);
  const [picked, setPicked] = useState(current?.orderItemId ?? null);

  useEffect(() => title.current?.focus(), []);

  const option = (id: string | null, name: string, detail: string, imageUrl?: string) => (
    <label key={id} className="flex cursor-pointer items-center gap-3.5 rounded-2xl border-[1.5px] border-surface-border p-3.5 has-checked:border-brand has-focus-visible:outline-2 has-focus-visible:outline-brand">
      <input type="radio" name="tag" checked={picked === id} onChange={() => setPicked(id)} className="size-5 shrink-0 accent-brand" />
      {imageUrl && <AssetImage src={imageUrl} alt="" className="size-12 shrink-0 rounded-xl bg-surface object-cover" />}
      <span className="min-w-0"><b className="block text-[15px] break-keep">{name}</b><span className="text-[13px] text-foreground-muted">{detail}</span></span>
    </label>
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col px-6 pt-5 pb-6 lg:overflow-y-auto">
      <h3 ref={title} tabIndex={-1} className="text-[20px] font-bold tracking-[-0.02em] outline-none">어떤 상품을 입었나요?</h3>
      <p className="mt-1 text-[14px] text-foreground-muted">배송이 끝난 구매 상품만 보여요.</p>
      <div className="mt-3 mb-5 flex flex-col gap-3">
        {isFailed ? <p role="alert" className="py-6 text-center text-[15px]">산 상품을 불러오지 못했어요. 뒤로 갔다가 다시 눌러 주세요.</p>
          : !items ? <p role="status" className="py-6 text-center text-[15px] text-foreground-muted">산 상품을 불러오는 중이에요.</p>
          : items.length === 0 ? <p className="py-6 text-center text-[15px] break-keep text-foreground-muted">배송이 끝난 상품이 아직 없어요.<br />태그 없이도 올릴 수 있어요.</p>
          : <>
              {items.map(({ orderItemId, product }) => option(orderItemId, product.name, "배송 완료", product.imageUrl))}
              {option(null, "태그 안 함", "상품 없이 사진만 올려요.")}
            </>}
      </div>
      <button type="button" disabled={!items?.length} onClick={() => onPick(items?.find(({ orderItemId }) => orderItemId === picked) ?? null)} className={`mt-auto w-full shrink-0 ${mainButton}`}>
        {picked ? "태그 붙이기" : "태그 없이 쓰기"}
      </button>
    </div>
  );
}
