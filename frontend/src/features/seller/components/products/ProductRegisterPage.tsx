"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card, ErrorText } from "@/components/Card";
import { dataUrlToBlob, shrinkPhoto } from "@/lib/photo";
import { CATEGORY_LABELS } from "../../categories";
import { EMPTY_PRODUCT, hasSizes, isClothes, isEdible, MAX_KEYWORDS, partsOf, toProductInput, type ProductForm } from "../../productForm";
import { createProduct } from "../../productsApi";
import type { ProductInput } from "../../productTypes";
import { Chip, InputField, plainButton, primaryButton, TextArea } from "../place/fields";
import { useSave } from "../place/useSave";
import { SellerFrame } from "../SellerFrame";
import { BasisChips } from "./BasisChips";
import { ChestChips, SizeNotes } from "./ChestChips";
import { OptionRows } from "./OptionRows";
import { PhotosCard } from "./PhotosCard";

export function ProductRegisterPage() {
  const router = useRouter();
  const [productId] = useState(() => crypto.randomUUID()); // 저장이 끊겨 다시 눌러도 한 번만 등록된다
  const [form, setForm] = useState<ProductForm>(EMPTY_PRODUCT);
  const [cover, setCover] = useState<File | null>(null);
  const [details, setDetails] = useState<File[]>([]);
  const { isSaving, error, setError, save } = useSave();
  const { category, isShoes, chest } = form;
  function change(values: Partial<ProductForm>) {
    setForm((prev) => ({ ...prev, ...values }));
    setError(undefined);
  }
  const field = (key: "name" | "brand" | "price" | "keywords" | "stock" | "ingredients") => ({
    value: form[key],
    onChange: (event: { target: { value: string } }) => change({ [key]: event.target.value }),
  });

  function submit(saleStatus: ProductInput["saleStatus"]) {
    const result = toProductInput(form, saleStatus);
    if ("error" in result) return setError(result.error);
    if (!cover) return setError("대표 사진을 골라 주세요.");
    void save(async () => {
      const shrunk = await shrinkPhoto(cover).catch(() => null);
      if (!shrunk) return setError("대표 사진을 읽지 못했어요. 다른 사진을 골라 주세요.");
      const { sizeStatus } = await createProduct(productId, result.input, dataUrlToBlob(shrunk), details);
      router.push(sizeStatus && sizeStatus !== "saved" ? `/seller/products/${productId}/sizes` : "/seller/products");
    });
  }

  return (
    <SellerFrame title="상품 등록" subtitle="팔 상품의 정보와 사진을 적어요." activeHref="/seller/products/new">
      <Card title="1. 어떤 상품인가요?">
        <div className="flex flex-wrap gap-2">
          {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
            <Chip key={value} isOn={category === value} onClick={() => change({ category: value })}>{label}</Chip>
          ))}
        </div>
        {isClothes(category) && (
          <fieldset className="mt-4">
            <legend className="mb-2 text-sm font-bold">옷인가요, 신발인가요?</legend>
            <div className="flex flex-wrap gap-2">
              <Chip isOn={!isShoes} onClick={() => change({ isShoes: false, basis: null })}>옷</Chip>
              <Chip isOn={isShoes} onClick={() => change({ isShoes: true, basis: null })}>신발</Chip>
            </div>
          </fieldset>
        )}
      </Card>

      <Card title="2. 기본 정보">
        <div className="grid gap-3 sm:grid-cols-3">
          <InputField label="상품 이름" maxLength={100} {...field("name")} />
          <InputField label="브랜드" maxLength={50} {...field("brand")} />
          <InputField label="가격" unit="원" maxLength={11} {...field("price")} />
        </div>
        <div className="mt-3">
          <InputField label={`검색 키워드 (쉼표로 나눠 ${MAX_KEYWORDS}개까지)`} placeholder="예: 겨울옷, 패딩, 방수" {...field("keywords")} />
        </div>
      </Card>

      <PhotosCard note={photoNote(category)} cover={cover} details={details} onCover={(photo) => { setCover(photo); setError(undefined); }} onDetails={setDetails} />

      {isClothes(category) ? (
        <Card title="4. 사이즈와 재고">
          <p className="mb-4 text-xs leading-5 text-(--sub)">
            {isShoes
              ? "신발 사이즈표는 AI가 읽지 않아요. 발길이와 발볼을 적고, 모르는 칸은 비워 두세요."
              : "치수를 모두 비워 두면 상세 사진의 사이즈표를 AI가 나중에 차례대로 읽어요. 읽지 못하면 사진을 보고 직접 적을 수 있어요."}
          </p>
          {!isShoes && <ChestChips value={chest} onChange={(next) => change({ chest: next })} />}
          <OptionRows isShoes={isShoes} chest={chest} rows={form.rows} onChange={(rows) => change({ rows })} />
          {!isShoes && <div className="mt-3"><SizeNotes rows={form.rows} chest={chest} /></div>}
          {hasSizes(form.rows, partsOf(isShoes, chest)) && <div className="mt-4"><BasisChips isShoes={isShoes} value={form.basis} onChange={(basis) => change({ basis })} /></div>}
        </Card>
      ) : (
        <Card title={isEdible(category) ? "4. 재고와 원료" : "4. 재고"}>
          <div className="grid gap-3">
            <div className="sm:w-1/3"><InputField label="재고" unit="개" maxLength={7} {...field("stock")} /></div>
            {isEdible(category) && <TextArea label="원료 (포장에 적힌 그대로)" maxLength={3000} placeholder="예: 닭고기, 고구마, 당근" {...field("ingredients")} />}
          </div>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <ErrorText id="product-register-error">{error}</ErrorText>
        <button type="button" disabled={isSaving} className={plainButton} onClick={() => submit("pending_review")}>등록 대기로 저장</button>
        <button type="button" disabled={isSaving} className={primaryButton} onClick={() => submit("on_sale")}>{isSaving ? "저장하는 중" : "판매 시작"}</button>
      </div>
    </SellerFrame>
  );
}

function photoNote(category: string): string {
  const base = "대표 사진 한 장은 꼭 필요해요. 상세 사진은 9장까지 넣을 수 있어요.";
  return isClothes(category) ? `${base} 사이즈표가 있는 사진도 함께 넣어 주세요.` : base;
}
