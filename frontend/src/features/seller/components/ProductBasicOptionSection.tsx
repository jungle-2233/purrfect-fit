"use client";

import { AssetImage } from "@/components/AssetImage";
import { Card, ErrorText } from "@/components/Card";
import { SELLER_CATEGORIES, getSellerSubCategories, type SellerNoticeGroup } from "../categories";
import { DEFAULT_SELLER_IMAGE_URL } from "../constants";
import type { SellerProductCategory, SellerProductDetail, SellerSaleStatus, SellerSizeMeasureType } from "../types";

interface Props {
  detail: SellerProductDetail;
  noticeGroup: SellerNoticeGroup;
  fieldErrors: Record<string, string>;
  onUpdateField: <K extends keyof SellerProductDetail>(key: K, value: SellerProductDetail[K]) => void;
  onChangeCategory: (category: SellerProductCategory) => void;
}

const INPUT_CLASS =
  "h-[38px] w-full rounded-[10px] border border-(--line) bg-(--field) px-3 text-sm font-bold outline-none focus:border-(--brand)";

function BasicInfoSection({
  detail,
  fieldErrors,
  onUpdateField,
  onChangeCategory,
}: Omit<Props, "noticeGroup">) {
  const subCategories = getSellerSubCategories(detail.category);

  return (
    <div id="sec-basic" className="scroll-mt-24">
      <Card title="1. 기본 정보">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prod-name" className="mb-1.5 block text-xs text-(--sub)">상품명 *</label>
            <input id="prod-name" type="text" value={detail.name} onChange={(e) => onUpdateField("name", e.target.value)} placeholder="예: 포근 누빔 플리스 베스트" className={INPUT_CLASS} />
            <ErrorText id="prod-name-error">{fieldErrors.name}</ErrorText>
          </div>
          <div>
            <label htmlFor="prod-brand" className="mb-1.5 block text-xs text-(--sub)">브랜드 *</label>
            <input id="prod-brand" type="text" value={detail.brand} onChange={(e) => onUpdateField("brand", e.target.value)} placeholder="예: 도그아이" className={INPUT_CLASS} />
            <ErrorText id="prod-brand-error">{fieldErrors.brand}</ErrorText>
          </div>
          <div>
            <label htmlFor="prod-category" className="mb-1.5 block text-xs text-(--sub)">카테고리 *</label>
            <select id="prod-category" value={detail.category} onChange={(e) => onChangeCategory(e.target.value as SellerProductCategory)} className={INPUT_CLASS}>
              {SELLER_CATEGORIES.map((cat) => (
                <option key={cat.code} value={cat.code}>{cat.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="prod-subcategory" className="mb-1.5 block text-xs text-(--sub)">세부 카테고리</label>
            <select id="prod-subcategory" value={detail.categoryDetail ?? ""} onChange={(e) => onUpdateField("categoryDetail", e.target.value || null)} className={INPUT_CLASS}>
              {subCategories.map((sub) => (
                <option key={sub} value={sub}>{sub}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="prod-price" className="mb-1.5 block text-xs text-(--sub)">판매가 (원) *</label>
            <input id="prod-price" type="number" min={0} value={detail.price || ""} onChange={(e) => onUpdateField("price", Number(e.target.value) || 0)} placeholder="34000" className={INPUT_CLASS} />
            <ErrorText id="prod-price-error">{fieldErrors.price}</ErrorText>
          </div>
          <div>
            <label htmlFor="prod-status" className="mb-1.5 block text-xs text-(--sub)">판매 상태</label>
            <select id="prod-status" value={detail.saleStatus} onChange={(e) => onUpdateField("saleStatus", e.target.value as SellerSaleStatus)} className={INPUT_CLASS}>
              <option value="pending_review">검수 대기</option>
              <option value="on_sale">판매 중</option>
              <option value="sold_out">품절</option>
            </select>
          </div>
        </div>
      </Card>
    </div>
  );
}

function MediaMaterialSection({
  detail,
  noticeGroup,
  fieldErrors,
  onUpdateField,
}: Omit<Props, "onChangeCategory">) {
  return (
    <div id="sec-media" className="scroll-mt-24">
      <Card title="2. 대표 이미지 · 소재/원료">
        <div className="grid gap-4 sm:grid-cols-[96px_1fr]">
          <div className="size-24 overflow-hidden rounded-xl border border-(--line) bg-(--field)">
            <AssetImage src={detail.imageUrl} alt={detail.name || "대표 이미지"} width={96} height={96} className="size-full object-cover" />
          </div>
          <div className="grid gap-3">
            <div>
              <label htmlFor="prod-image-url" className="mb-1.5 block text-xs text-(--sub)">대표 이미지 경로/URL *</label>
              <input id="prod-image-url" type="text" value={detail.imageUrl} onChange={(e) => onUpdateField("imageUrl", e.target.value)} placeholder={DEFAULT_SELLER_IMAGE_URL} className={INPUT_CLASS} />
              <ErrorText id="prod-image-url-error">{fieldErrors.imageUrl}</ErrorText>
            </div>
            {noticeGroup === "clothes" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="prod-measure-type" className="mb-1.5 block text-xs text-(--sub)">치수 기준</label>
                  <select id="prod-measure-type" value={detail.sizeMeasureType} onChange={(e) => onUpdateField("sizeMeasureType", e.target.value as SellerSizeMeasureType)} className={INPUT_CLASS}>
                    <option value="garment">제품 실측 기준</option>
                    <option value="body">권장 반려견 체형 기준</option>
                  </select>
                </div>
                <label className="flex cursor-pointer items-center gap-2 self-end pb-2 text-sm font-bold">
                  <input type="checkbox" checked={Boolean(detail.isStretchy)} onChange={(e) => onUpdateField("isStretchy", e.target.checked)} className="size-4 accent-(--brand)" />
                  신축성 있는 원단/소재예요
                </label>
                <div className="sm:col-span-2">
                  <label htmlFor="prod-materials" className="mb-1.5 block text-xs text-(--sub)">소재 · 원단 상세</label>
                  <input id="prod-materials" type="text" value={detail.rawMaterials ?? ""} onChange={(e) => onUpdateField("rawMaterials", e.target.value || null)} placeholder="예: 겉감 폴리에스터 100%, 안감 오가닉 코튼 100%" className={INPUT_CLASS} />
                </div>
              </div>
            ) : (
              <div>
                <label htmlFor="prod-ingredients" className="mb-1.5 block text-xs text-(--sub)">원료 · 성분 원문 *</label>
                <textarea id="prod-ingredients" rows={3} value={detail.rawIngredients ?? ""} onChange={(e) => onUpdateField("rawIngredients", e.target.value || null)} placeholder="예: 연어 45%, 고구마 28%, 완두콩, 연어오일, 비타민믹스" className="w-full rounded-[10px] border border-(--line) bg-(--field) p-3 text-sm outline-none focus:border-(--brand)" />
                <ErrorText id="prod-ingredients-error">{fieldErrors.rawIngredients}</ErrorText>
              </div>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

export function ProductBasicOptionSection(props: Props) {
  return (
    <>
      <BasicInfoSection
        detail={props.detail}
        fieldErrors={props.fieldErrors}
        onUpdateField={props.onUpdateField}
        onChangeCategory={props.onChangeCategory}
      />
      <MediaMaterialSection
        detail={props.detail}
        noticeGroup={props.noticeGroup}
        fieldErrors={props.fieldErrors}
        onUpdateField={props.onUpdateField}
      />
    </>
  );
}
