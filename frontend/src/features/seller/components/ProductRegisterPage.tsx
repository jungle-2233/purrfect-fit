"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useProductRegisterForm } from "../hooks/useProductRegisterForm";
import type { SellerProductAction, SellerProductDetail } from "../types";
import { findForbiddenReturnPhrases, validateNoticeInfo } from "../validation";
import { ProductBasicOptionSection } from "./ProductBasicOptionSection";
import { ProductNoticeShippingSection } from "./ProductNoticeShippingSection";
import { ProductPreviewDialog } from "./ProductPreviewDialog";
import { ProductSizeOptionCard } from "./ProductSizeOptionCard";
import { ProductSpecGateSection } from "./ProductSpecGateSection";
import { SellerFrame } from "./SellerFrame";
import { ProductRegisterSkeletonBody, SELLER_PAGE_META } from "./SellerSkeletons";

interface StepItem {
  href: string;
  label: string;
  done: boolean;
  pendingLabel?: string;
}

function buildQuickJumpItems(
  detail: SellerProductDetail,
  noticeGroup: "clothes" | "food",
  unresolvedCount: number,
): StepItem[] {
  const basicDone = Boolean(detail.name.trim() && detail.brand.trim() && detail.price > 0);
  const mediaDone =
    Boolean(detail.imageUrl.trim()) &&
    (noticeGroup === "food" ? Boolean(detail.rawIngredients?.trim()) : true);
  const sizeDone =
    detail.options.length > 0 && (noticeGroup === "food" || detail.sizes.length > 0);
  const hasExtracted = detail.specCells.length > 0;
  const aiDone = hasExtracted && unresolvedCount === 0;
  const keywordDone = detail.tags.length > 0 || detail.searchKeywords.length > 0;
  const noticeDone = validateNoticeInfo(noticeGroup, detail.noticeInfo).valid;
  const shippingDone =
    Boolean(detail.shippingPolicy.courier.trim()) &&
    findForbiddenReturnPhrases(detail.shippingPolicy.returnNotice).length === 0;

  return [
    { href: "#sec-basic", label: "1. 기본 정보", done: basicDone },
    { href: "#sec-media", label: "2. 이미지·소재", done: mediaDone },
    { href: "#sec-sizes", label: "3. 사이즈·옵션", done: sizeDone },
    {
      href: "#sec-ai-gate",
      label: "4. 치수 자동 입력",
      done: aiDone,
      pendingLabel: !hasExtracted ? "선택" : `${unresolvedCount}건`,
    },
    { href: "#sec-keywords", label: "5. 키워드", done: keywordDone },
    { href: "#sec-notice", label: "6. 고시정보", done: noticeDone },
    { href: "#sec-shipping", label: "7. 배송·반품", done: shippingDone },
  ];
}

function StepNavigationBar({ items }: { items: StepItem[] }) {
  return (
    <div className="sticky top-14 z-20 -mx-4 -mt-2 bg-background px-4 pt-2 pb-2 lg:-mx-8 lg:px-8">
      <nav
        aria-label="상품 등록 단계 이동"
        className="flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-(--line) bg-white p-2 shadow-pawfit-sm"
      >
        {items.map((item) => (
          <a
            key={item.href}
            href={item.href}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap text-foreground transition hover:bg-(--field)"
          >
            <span>{item.label}</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none font-bold ${
                item.done ? "bg-safe-soft text-safe" : "bg-warn-soft text-warn"
              }`}
            >
              {item.done ? "완료" : (item.pendingLabel ?? "확인")}
            </span>
          </a>
        ))}
      </nav>
    </div>
  );
}

function RegisterBottomBar({
  unresolvedCount,
  hasExtracted,
  saving,
  onSave,
  onOpenPreview,
}: {
  unresolvedCount: number;
  hasExtracted: boolean;
  saving: boolean;
  onSave: (action: SellerProductAction) => Promise<boolean>;
  onOpenPreview: () => void;
}) {
  const statusText = !hasExtracted
    ? "등록 정보 입력 후 임시저장 또는 등록 완료를 눌러 주세요"
    : unresolvedCount > 0
      ? `확인 필요한 치수 ${unresolvedCount}건이 남아 있어요`
      : "입력 정보 확인 완료";
  const statusColor = !hasExtracted
    ? "text-warn"
    : unresolvedCount > 0
      ? "text-(--danger)"
      : "text-safe";

  return (
    <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-(--line) bg-white/95 px-4 py-3.5 backdrop-blur lg:-mx-8 lg:px-8">
      <span className={`text-xs font-bold ${statusColor}`}>{statusText}</span>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={() => onSave("draft")}
          className="h-9 cursor-pointer rounded-lg border border-(--line) bg-white px-4 text-xs font-bold text-(--brand) hover:bg-(--field) disabled:opacity-50"
        >
          임시저장
        </button>
        <button
          type="button"
          onClick={onOpenPreview}
          className="h-9 cursor-pointer rounded-lg bg-(--chip) px-4 text-xs font-bold text-(--brand) hover:bg-brand-soft"
        >
          미리보기
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => onSave("publish")}
          className="h-9 cursor-pointer rounded-lg bg-(--brand) px-4 text-xs font-bold text-white hover:bg-brand-hover disabled:opacity-50"
        >
          {saving ? "저장 중..." : "상품 등록 완료"}
        </button>
      </div>
    </div>
  );
}

function ProductRegisterContent({ productId }: { productId: string | null }) {
  const form = useProductRegisterForm(productId);
  const [previewOpen, setPreviewOpen] = useState(false);

  const pageMeta = productId ? SELLER_PAGE_META.productEdit : SELLER_PAGE_META.productNew;

  if (form.loading) {
    return (
      <SellerFrame
        {...pageMeta}
        storeName={form.storeName}
        badges={form.badges}
        activeHref="/seller/products/new"
        hideDefaultAction
      >
        <ProductRegisterSkeletonBody />
      </SellerFrame>
    );
  }

  if (form.loadError) {
    return (
      <SellerFrame
        {...pageMeta}
        storeName={form.storeName}
        badges={form.badges}
        activeHref="/seller/products/new"
        hideDefaultAction
      >
        <section role="alert" className="grid justify-items-start gap-3 rounded-2xl border border-(--line) bg-white p-6">
          <h2 className="text-lg font-bold text-(--danger)">상품 정보를 불러오지 못했어요</h2>
          <p className="text-sm text-(--sub)">{form.loadError}</p>
          <button
            type="button"
            onClick={form.retryLoad}
            className="cursor-pointer rounded-xl bg-(--brand) px-4 py-2 text-sm font-bold text-white"
          >
            다시 시도
          </button>
        </section>
      </SellerFrame>
    );
  }

  const jumpItems = buildQuickJumpItems(form.detail, form.noticeGroup, form.unresolvedCount);
  const hasExtracted = form.detail.specCells.length > 0;

  return (
    <SellerFrame
      {...pageMeta}
      storeName={form.storeName}
      badges={form.badges}
      activeHref="/seller/products/new"
      hideDefaultAction
    >
      <StepNavigationBar items={jumpItems} />

      <div className="grid min-w-0 gap-4 pb-6">
        {form.summaryErrors.length > 0 && (
          <section role="alert" className="rounded-2xl border border-(--danger) bg-danger-soft p-4 text-xs text-(--danger)">
            <strong className="mb-1 block text-sm">공식 스펙 반영 전 아래 항목을 확인해 주세요.</strong>
            <ul className="list-disc pl-4 leading-5">
              {form.summaryErrors.map((err) => (<li key={err}>{err}</li>))}
            </ul>
          </section>
        )}
        {form.actionError && (
          <p role="alert" className="rounded-xl border border-(--danger) bg-danger-soft px-4 py-3 text-xs font-bold text-(--danger)">
            {form.actionError}
          </p>
        )}
        {form.statusMessage && (
          <p role="status" className="rounded-xl border border-safe bg-safe-soft px-4 py-3 text-xs font-bold text-safe">
            {form.statusMessage}
          </p>
        )}

        <ProductBasicOptionSection
          detail={form.detail}
          noticeGroup={form.noticeGroup}
          fieldErrors={form.fieldErrors}
          onUpdateField={form.updateField}
          onChangeCategory={form.changeCategory}
        />
        <ProductSizeOptionCard
          detail={form.detail}
          noticeGroup={form.noticeGroup}
          fieldErrors={form.fieldErrors}
          onAddSizeRow={form.addSizeRow}
          onRemoveSizeRow={form.removeSizeRow}
          onUpdateSizeRow={form.updateSizeRow}
          onAddOptionRow={form.addOptionRow}
          onRemoveOptionRow={form.removeOptionRow}
          onUpdateOptionRow={form.updateOptionRow}
        />
        <ProductSpecGateSection
          specCells={form.detail.specCells}
          sizes={form.detail.sizes}
          extracting={form.extracting}
          publishedSpecVersion={form.detail.publishedSpecVersion}
          error={form.fieldErrors.specCells}
          onRunAiExtract={form.runAiExtract}
          onUpdateCellDraft={form.updateSpecCellDraft}
          onResolveCell={form.resolveSpecCell}
        />
        <ProductNoticeShippingSection
          detail={form.detail}
          noticeGroup={form.noticeGroup}
          fieldErrors={form.fieldErrors}
          onAddTag={form.addTag}
          onRemoveTag={form.removeTag}
          onAddKeyword={form.addKeyword}
          onRemoveKeyword={form.removeKeyword}
          onUpdateNoticeField={form.updateNoticeField}
          onUpdateShippingField={form.updateShippingField}
        />
      </div>

      <RegisterBottomBar
        unresolvedCount={form.unresolvedCount}
        hasExtracted={hasExtracted}
        saving={form.saving}
        onSave={form.saveProduct}
        onOpenPreview={() => setPreviewOpen(true)}
      />

      {previewOpen && <ProductPreviewDialog detail={form.detail} onClose={() => setPreviewOpen(false)} />}
    </SellerFrame>
  );
}

export function ProductRegisterPage() {
  const searchParams = useSearchParams();
  const productId = searchParams.get("productId");
  return <ProductRegisterContent key={productId ?? "new"} productId={productId} />;
}