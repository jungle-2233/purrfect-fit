"use client";

import { useEffect, useRef } from "react";
import { isClothes, toCount, type ProductForm } from "../../productForm";
import type { FeatureChoice } from "../../productTypes";
import { LocalPhoto } from "./LocalPhoto";

type Props = { form: ProductForm; features: FeatureChoice[]; cover: File | null; details: File[]; onClose: () => void };

/** 저장하기 전에 보호자에게 보일 내용을 모아 본다. 안 적은 것은 비어 있다고 알린다. */
export function ProductPreview({ form, features, cover, details, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const price = toCount(form.price);
  const names = features.filter(({ code }) => form.tags.includes(code)).map(({ name }) => name);
  const sizes = isClothes(form.category) ? form.rows.map((row) => row.label.trim()).filter(Boolean) : [];

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog ref={ref} aria-labelledby="product-preview-title" onClose={onClose}
      className="m-auto max-h-[92dvh] w-[min(560px,94vw)] max-w-none overflow-y-auto rounded-[20px] bg-white p-5 text-foreground shadow-2xl backdrop:bg-foreground/40 sm:p-7">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 id="product-preview-title" className="text-lg font-bold">미리보기</h2>
        <button type="button" aria-label="미리보기 닫기" onClick={() => ref.current?.close()} className="size-11 cursor-pointer rounded-full text-xl hover:bg-(--field)">✕</button>
      </div>
      <p className="mb-4 text-xs text-(--sub)">보호자에게 보일 내용이에요. 실제 화면과 모양은 다를 수 있어요.</p>
      <div className="grid aspect-square place-items-center overflow-hidden rounded-2xl bg-(--field) text-sm text-(--sub)">
        {cover ? <LocalPhoto photo={cover} alt="대표 사진" /> : "대표 사진이 아직 없어요"}
      </div>
      <p className="mt-4 text-sm font-bold text-(--sub)">{form.brand.trim() || "브랜드를 적지 않았어요"}</p>
      <p className="mt-1 text-lg font-bold break-words">{form.name.trim() || "상품 이름을 적지 않았어요"}</p>
      <p className="mt-1 text-xl font-extrabold">{price === null ? "가격을 적지 않았어요" : `${price.toLocaleString("ko-KR")}원`}</p>
      {names.length > 0 && <p className="mt-3 text-sm">{names.join(" · ")}</p>}
      {sizes.length > 0 && <p className="mt-2 text-sm">사이즈: {sizes.join(", ")}</p>}
      {details.length > 0 && (
        <div className="mt-5 grid gap-2">
          {details.map((photo, index) => (
            <LocalPhoto key={`${photo.name}-${index}`} photo={photo} alt={`상세 사진 ${index + 1}`} className="w-full" />
          ))}
        </div>
      )}
    </dialog>
  );
}
