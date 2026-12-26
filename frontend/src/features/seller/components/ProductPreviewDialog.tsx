"use client";

import { useEffect, useRef } from "react";
import { AssetImage } from "@/components/AssetImage";
import { formatSellerCategoryPath, getSellerNoticeGroup } from "../categories";
import type { SellerProductDetail } from "../types";
import { getNoticeFieldsForGroup } from "../validation";

interface Props {
  detail: SellerProductDetail;
  onClose: () => void;
}

function formatCm(value: number | null): string {
  return value === null ? "미기재" : `${value}cm`;
}

export function ProductPreviewDialog({ detail, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const noticeGroup = getSellerNoticeGroup(detail.category);
  const noticeFields = getNoticeFieldsForGroup(noticeGroup);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="product-preview-title"
      onClose={onClose}
      className="m-auto max-h-[92dvh] w-[min(720px,94vw)] max-w-none overflow-y-auto rounded-[20px] bg-white p-6 text-foreground shadow-2xl backdrop:bg-foreground/40 backdrop:backdrop-blur-md sm:p-8"
    >
      <div className="flex items-center justify-between border-b-2 border-(--brand) pb-3">
        <div>
          <p className="text-xs font-bold text-(--sub)">구매자 화면 미리보기</p>
          <h2 id="product-preview-title" className="text-xl font-bold">
            {detail.name.trim() || "상품명 미입력"}
          </h2>
        </div>
        <button
          type="button"
          aria-label="미리보기 닫기"
          onClick={() => ref.current?.close()}
          className="size-9 cursor-pointer rounded-full text-xl hover:bg-(--field)"
        >
          ✕
        </button>
      </div>

      <div className="mt-5 grid gap-5">
        <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-(--line) bg-(--field) p-4">
          <div className="size-24 shrink-0 overflow-hidden rounded-xl border border-(--line) bg-white">
            <AssetImage
              src={detail.imageUrl}
              alt={detail.name || "상품 미리보기"}
              width={96}
              height={96}
              className="size-full object-cover"
            />
          </div>
          <div className="min-w-0 flex-1 grid gap-1">
            <p className="text-xs font-bold text-(--sub)">
              {detail.brand.trim() || "브랜드 미입력"} · {formatSellerCategoryPath(detail.category, detail.categoryDetail)}
            </p>
            <p className="text-lg font-bold">{detail.name.trim() || "상품명 미입력"}</p>
            <p className="text-base font-bold text-(--brand)">
              {detail.price > 0 ? `${detail.price.toLocaleString("ko-KR")}원` : "가격 미입력"}
            </p>
          </div>
        </div>

        {noticeGroup === "clothes" && detail.sizes.length > 0 && (
          <section className="grid gap-2">
            <h3 className="text-sm font-bold">
              사이즈 실측표 ({detail.sizeMeasureType === "garment" ? "제품 실측" : "권장 체형"})
            </h3>
            <div className="overflow-x-auto rounded-xl border border-(--line)">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-(--line) bg-(--field) text-(--sub)">
                    <th className="px-3 py-2 font-bold">사이즈</th>
                    <th className="px-3 py-2 font-bold">목둘레</th>
                    <th className="px-3 py-2 font-bold">가슴둘레</th>
                    <th className="px-3 py-2 font-bold">등길이</th>
                    <th className="px-3 py-2 font-bold">소매</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--line)">
                  {detail.sizes.map((size, idx) => (
                    <tr key={size.sizeId ?? `preview-size-${idx}`}>
                      <td className="px-3 py-2 font-bold">{size.sizeLabel || "-"}</td>
                      <td className="px-3 py-2">{formatCm(size.neckCm)}</td>
                      <td className="px-3 py-2">{formatCm(size.chestCm)}</td>
                      <td className="px-3 py-2">{formatCm(size.backCm)}</td>
                      <td className={`px-3 py-2 ${size.sleeveCm === null ? "text-(--sub)" : "font-bold"}`}>
                        {formatCm(size.sleeveCm)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section className="grid gap-1.5 rounded-xl border border-(--line) p-4 text-xs">
          <h3 className="text-sm font-bold">{noticeGroup === "food" ? "원료 · 성분" : "소재 · 원단"}</h3>
          <p className="text-(--sub)">
            {noticeGroup === "food"
              ? (detail.rawIngredients?.trim() || "원료 정보 미입력")
              : (detail.rawMaterials?.trim() || "소재 정보 미입력")}
          </p>
        </section>

        <section className="grid gap-2 rounded-xl border border-(--line) p-4 text-xs">
          <h3 className="text-sm font-bold">상품정보제공고시</h3>
          <dl className="grid gap-1.5 sm:grid-cols-2">
            {noticeFields.map((field) => (
              <div key={field.key} className="grid gap-0.5">
                <dt className="text-(--sub)">{field.label}</dt>
                <dd className="font-bold">{detail.noticeInfo[field.key]?.trim() || "미입력"}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="grid gap-1.5 rounded-xl border border-(--line) bg-(--field) p-4 text-xs">
          <h3 className="text-sm font-bold">배송 · 반품/교환 안내</h3>
          <p>
            택배사: <strong>{detail.shippingPolicy.courier || "미입력"}</strong> · 배송비{" "}
            <strong>{detail.shippingPolicy.shippingFee.toLocaleString("ko-KR")}원</strong> (
            {detail.shippingPolicy.freeThreshold.toLocaleString("ko-KR")}원 이상 무료)
          </p>
          <p>
            반품비 {detail.shippingPolicy.returnFee.toLocaleString("ko-KR")}원 · 교환비{" "}
            {detail.shippingPolicy.exchangeFee.toLocaleString("ko-KR")}원
          </p>
          <p className="text-(--sub)">{detail.shippingPolicy.returnNotice || "반품 안내 미입력"}</p>
        </section>
      </div>
    </dialog>
  );
}
