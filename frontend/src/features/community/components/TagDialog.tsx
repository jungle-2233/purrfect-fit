"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { fetchTaggable } from "../api";
import { useList } from "../hooks/useList";
import type { Purchase } from "../types";
import { mainButton, softButton } from "./styles";

type Props = { current: Purchase | null; onPick: (purchase: Purchase | null) => void; onClose: () => void };

/** 배송이 끝난 구매 상품 가운데 사진 속 상품을 하나 고르는 창 */
export function TagDialog({ current, onPick, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const { items, isFailed } = useList(fetchTaggable);
  const [picked, setPicked] = useState(current?.orderItemId ?? null);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const option = (id: string | null, name: string, detail: string, imageUrl?: string) => (
    <label key={id} className="flex cursor-pointer items-center gap-3.5 rounded-2xl border-[1.5px] border-surface-border p-3.5 has-checked:border-brand has-focus-visible:outline-2 has-focus-visible:outline-brand">
      <input type="radio" name="tag" checked={picked === id} onChange={() => setPicked(id)} className="size-5 shrink-0 accent-brand" />
      {imageUrl && <AssetImage src={imageUrl} alt="" className="size-12 shrink-0 rounded-xl bg-surface object-cover" />}
      <span className="min-w-0"><b className="block text-[15px] break-keep">{name}</b><span className="text-[13px] text-foreground-muted">{detail}</span></span>
    </label>
  );

  return (
    <dialog ref={ref} aria-labelledby={title} onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="m-auto max-h-[92dvh] w-[min(480px,92vw)] overflow-y-auto rounded-3xl bg-white p-6 text-foreground shadow-2xl backdrop:bg-[#2a211e]/45 sm:p-7">
      <h2 id={title} className="text-[21px] font-bold tracking-[-0.02em]">어떤 상품을 입었나요?</h2>
      <p className="mt-1 text-[14px] text-foreground-muted">배송이 끝난 구매 상품만 보여요.</p>
      <div className="mt-3 flex flex-col gap-2.5">
        {isFailed ? <p role="alert" className="py-6 text-center text-[15px]">산 상품을 불러오지 못했어요. 창을 닫고 다시 열어 주세요.</p>
          : !items ? <p role="status" className="py-6 text-center text-[15px] text-foreground-muted">산 상품을 불러오는 중이에요.</p>
          : items.length === 0 ? <p className="py-6 text-center text-[15px] break-keep text-foreground-muted">배송이 끝난 상품이 아직 없어요.<br />태그 없이도 올릴 수 있어요.</p>
          : <>
              {items.map(({ orderItemId, product }) => option(orderItemId, product.name, "배송 완료", product.imageUrl))}
              {option(null, "태그 안 함", "상품 없이 사진만 올려요.")}
            </>}
      </div>
      <div className="mt-[18px] flex gap-2.5">
        <button type="button" onClick={onClose} className={softButton}>취소</button>
        <button type="button" disabled={!items?.length} onClick={() => onPick(items?.find(({ orderItemId }) => orderItemId === picked) ?? null)} className={`flex-1 ${mainButton}`}>
          {picked ? "태그 붙이기" : "태그 없이 쓰기"}
        </button>
      </div>
    </dialog>
  );
}
