"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Card, ErrorText } from "@/components/Card";
import { useConfirm } from "@/components/useConfirm";
import { useMockSession } from "@/entities/session/useMockSession";
import { dataUrlToBlob, shrinkPhoto } from "@/lib/photo";
import { useProductChoices } from "../../hooks/useProductChoices";
import { clearDraft, readDraft, saveDraft } from "../../productDraft";
import { EMPTY_PRODUCT, hasSizes, isClothes, isEdible, MAX_KEYWORDS, missingFields, partsOf, toProductInput, type ProductForm } from "../../productForm";
import { createProduct } from "../../productsApi";
import type { ProductInput } from "../../productTypes";
import { Chip, InputField, plainButton, primaryButton, TextArea } from "../place/fields";
import { useSave } from "../place/useSave";
import { SellerFrame } from "../SellerFrame";
import { BasisChips } from "./BasisChips";
import { ChestChips, SizeNotes } from "./ChestChips";
import { FeaturesCard } from "./FeaturesCard";
import { OptionRows } from "./OptionRows";
import { PhotosCard } from "./PhotosCard";
import { ProductPreview } from "./ProductPreview";

export function ProductRegisterPage() {
  const router = useRouter();
  const [productId] = useState(() => crypto.randomUUID()); // 저장이 끊겨 다시 눌러도 한 번만 등록된다
  const [form, setForm] = useState<ProductForm>(EMPTY_PRODUCT);
  const [cover, setCover] = useState<File | null>(null);
  const [details, setDetails] = useState<File[]>([]);
  const { isSaving, error, setError, save } = useSave();
  const [notice, setNotice] = useState("");
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  // 이어 쓰거나, 지우거나, 바꾸기로 해서 전에 쓴 글을 더 지킬 필요가 없다
  const [isDraftSettled, setIsDraftSettled] = useState(false);
  const { confirm, dialog } = useConfirm();
  const userId = useMockSession().session?.userId;
  const savedDraft = useMemo(() => (userId ? readDraft(userId) : null), [userId]);
  const oldDraft = isDraftSettled ? null : savedDraft;
  const { choices, isFailed, retry } = useProductChoices();
  const { category, isShoes, chest } = form;
  const chosen = choices?.categories.find(({ code }) => code === category);
  const features = (isClothes(category) && isShoes ? choices?.shoeFeatures : chosen?.features) ?? [];
  const missing = missingFields(form, !!cover);
  function change(values: Partial<ProductForm>) {
    setForm((prev) => ({ ...prev, ...values }));
    setError(undefined);
    setNotice("");
  }
  /** 고를 수 있는 특징이 달라지므로 전에 고른 것은 지운다. */
  function changeKind(values: Partial<ProductForm>) {
    change({ ...values, tags: [], isStretchy: null });
  }
  async function keepDraft() {
    if (oldDraft && !(await confirm("전에 임시저장한 글을 바꿀까요?", "바꾸기", { detail: `"${oldDraft.name.trim() || "이름 없는 상품"}" 글이 사라져요.`, icon: "!", isDanger: true }))) return;
    if (!userId || !saveDraft(userId, form)) return setError("이 브라우저에 임시저장하지 못했어요.");
    setIsDraftSettled(true);
    setNotice("이 브라우저에 임시저장했어요. 사진은 저장되지 않아 다시 골라야 해요.");
  }
  function dropDraft() {
    if (userId) clearDraft(userId);
    setIsDraftSettled(true);
  }
  function resumeDraft(saved: ProductForm) {
    change(saved);
    setIsDraftSettled(true);
  }
  const field = (key: "name" | "brand" | "price" | "keywords" | "stock" | "ingredients") => ({
    value: form[key],
    onChange: (event: { target: { value: string } }) => change({ [key]: event.target.value }),
  });

  function submit(saleStatus: ProductInput["saleStatus"]) {
    setNotice("");
    const result = toProductInput(form, saleStatus);
    if ("error" in result) return setError(result.error);
    if (!cover) return setError("대표 사진을 골라 주세요.");
    void save(async () => {
      const shrunk = await shrinkPhoto(cover).catch(() => null);
      if (!shrunk) return setError("대표 사진을 읽지 못했어요. 다른 사진을 골라 주세요.");
      const { sizeStatus } = await createProduct(productId, result.input, dataUrlToBlob(shrunk), details);
      if (userId && !oldDraft) clearDraft(userId);
      router.push(sizeStatus && sizeStatus !== "saved" ? `/seller/products/${productId}/sizes` : "/seller/products");
    });
  }

  return (
    <SellerFrame title="상품 등록" subtitle="팔 상품의 정보와 사진을 적어요." activeHref="/seller/products/new">
      {oldDraft && form === EMPTY_PRODUCT && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-(--notice) px-5 py-3">
          <p className="text-sm font-bold text-(--brand)">임시저장한 상품이 있어요{oldDraft.name.trim() && `: ${oldDraft.name.trim()}`}</p>
          <div className="flex gap-2">
            <button type="button" className={plainButton} onClick={dropDraft}>지우기</button>
            <button type="button" className={primaryButton} onClick={() => resumeDraft(oldDraft)}>이어 쓰기</button>
          </div>
        </div>
      )}

      <Card title="1. 어떤 상품인가요?">
        {isFailed && (
          <div className="flex flex-wrap items-center gap-3">
            <ErrorText id="product-choices-error">상품 종류를 불러오지 못했어요.</ErrorText>
            <button type="button" className={plainButton} onClick={retry}>다시 시도</button>
          </div>
        )}
        {!choices && !isFailed && <p role="status" className="text-sm text-(--sub)">상품 종류를 불러오는 중이에요.</p>}
        <div className="flex flex-wrap gap-2">
          {choices?.categories.map(({ code, name }) => (
            <Chip key={code} isOn={category === code} onClick={() => category !== code && changeKind({ category: code })}>{name}</Chip>
          ))}
        </div>
        {isClothes(category) && (
          <fieldset className="mt-4">
            <legend className="mb-2 text-sm font-bold">옷인가요, 신발인가요?</legend>
            <div className="flex flex-wrap gap-2">
              <Chip isOn={!isShoes} onClick={() => isShoes && changeKind({ isShoes: false, basis: null })}>옷</Chip>
              <Chip isOn={isShoes} onClick={() => !isShoes && changeKind({ isShoes: true, basis: null })}>신발</Chip>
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

      {choices && features.length > 0 && (
        <FeaturesCard features={features} conflicts={choices.conflicts} tags={form.tags} onTags={(tags) => change({ tags })}
          asksStretch={isClothes(category) && !isShoes} isStretchy={form.isStretchy} onStretch={(isStretchy) => change({ isStretchy })} />
      )}

      <p className="text-right text-xs font-bold text-(--sub)">
        {missing.length ? `아직 안 채운 필수 항목 ${missing.length}개: ${missing.join(", ")}` : "필수 항목을 모두 채웠어요."}
      </p>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <p role="status" className="text-xs font-bold text-(--brand)">{notice}</p>
        <ErrorText id="product-register-error">{error}</ErrorText>
        <button type="button" disabled={isSaving} className={plainButton} onClick={keepDraft}>임시저장</button>
        <button type="button" className={plainButton} onClick={() => setIsPreviewOpen(true)}>미리보기</button>
        <button type="button" disabled={isSaving} className={plainButton} onClick={() => submit("pending_review")}>등록 대기로 저장</button>
        <button type="button" disabled={isSaving} className={primaryButton} onClick={() => submit("on_sale")}>{isSaving ? "저장하는 중" : "판매 시작"}</button>
      </div>
      {isPreviewOpen && <ProductPreview form={form} features={features} cover={cover} details={details} onClose={() => setIsPreviewOpen(false)} />}
      {dialog}
    </SellerFrame>
  );
}

function photoNote(category: string): string {
  const base = "대표 사진 한 장은 꼭 필요해요. 상세 사진은 9장까지 넣을 수 있어요.";
  return isClothes(category) ? `${base} 사이즈표가 있는 사진도 함께 넣어 주세요.` : base;
}
