"use client";

import { useState } from "react";
import { Card, ErrorText, Note } from "@/components/Card";
import type { SellerNoticeGroup } from "../categories";
import { DEFAULT_SELLER_COURIER } from "../constants";
import type { SellerProductDetail, SellerShippingPolicy } from "../types";
import {
  findForbiddenReturnPhrases,
  getNoticeFieldsForGroup,
  hasForbiddenReferenceNotice,
} from "../validation";

interface Props {
  detail: SellerProductDetail;
  noticeGroup: SellerNoticeGroup;
  fieldErrors: Record<string, string>;
  onAddTag: (tag: string) => void;
  onRemoveTag: (tag: string) => void;
  onAddKeyword: (keyword: string) => void;
  onRemoveKeyword: (keyword: string) => void;
  onUpdateNoticeField: (key: string, value: string) => void;
  onUpdateShippingField: <K extends keyof SellerShippingPolicy>(
    key: K,
    value: SellerShippingPolicy[K],
  ) => void;
}

const INPUT_CLASS =
  "h-[38px] w-full rounded-[10px] border border-(--line) bg-(--field) px-3 text-sm font-bold outline-none focus:border-(--brand)";

const PRESET_TAGS_BY_GROUP: Record<SellerNoticeGroup, readonly string[]> = {
  clothes: ["소형견", "중형견", "대형견", "가을겨울", "사계절", "신축성보통", "산책용"],
  food: ["소형견", "중형견", "대형견", "그레인프리", "저알러지", "수제간식", "기호성우수"],
};

function KeywordsSection({
  detail,
  noticeGroup,
  onAddTag,
  onRemoveTag,
  onAddKeyword,
  onRemoveKeyword,
}: Pick<Props, "detail" | "noticeGroup" | "onAddTag" | "onRemoveTag" | "onAddKeyword" | "onRemoveKeyword">) {
  const [tagInput, setTagInput] = useState("");
  const [keywordInput, setKeywordInput] = useState("");
  const presetTags = PRESET_TAGS_BY_GROUP[noticeGroup];

  return (
    <div id="sec-keywords" className="scroll-mt-24">
      <Card title="5. 검색 키워드 · 태그 (소재/계절/체급)">
        <div className="grid gap-4">
          <div className="grid gap-2">
            <span className="text-xs font-bold text-(--sub)">추천 태그 (클릭하여 추가)</span>
            <div className="flex flex-wrap gap-1.5">
              {presetTags.map((preset) => {
                const selected = detail.tags.includes(preset);
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => (selected ? onRemoveTag(preset) : onAddTag(preset))}
                    className={`cursor-pointer rounded-full px-3 py-1 text-xs font-bold transition ${
                      selected ? "bg-(--brand) text-white" : "bg-(--field) text-(--sub) hover:bg-(--chip)"
                    }`}
                  >
                    {selected ? `✓ ${preset}` : `+ ${preset}`}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                aria-label="직접 태그 입력"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                placeholder="태그 입력 (예: 실내복)"
                className={INPUT_CLASS}
              />
              <button
                type="button"
                onClick={() => {
                  onAddTag(tagInput);
                  setTagInput("");
                }}
                className="shrink-0 cursor-pointer rounded-[10px] border border-(--line) bg-white px-3 text-xs font-bold text-(--brand) hover:bg-(--field)"
              >
                태그 추가
              </button>
            </div>
            {detail.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {detail.tags.map((tag) => (
                  <span key={tag} className="inline-flex items-center gap-1.5 rounded-full bg-(--chip) px-3 py-1 text-xs font-bold text-(--brand)">
                    #{tag}
                    <button type="button" aria-label={`${tag} 태그 삭제`} onClick={() => onRemoveTag(tag)} className="cursor-pointer">✕</button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="grid gap-2">
            <span className="text-xs font-bold text-(--sub)">검색 키워드</span>
            <div className="flex gap-2">
              <input
                type="text"
                aria-label="검색 키워드 입력"
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                placeholder="예: 강아지패딩, 누빔조끼"
                className={INPUT_CLASS}
              />
              <button
                type="button"
                onClick={() => {
                  onAddKeyword(keywordInput);
                  setKeywordInput("");
                }}
                className="shrink-0 cursor-pointer rounded-[10px] border border-(--line) bg-white px-3 text-xs font-bold text-(--brand) hover:bg-(--field)"
              >
                키워드 추가
              </button>
            </div>
            {detail.searchKeywords.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {detail.searchKeywords.map((kw) => (
                  <span key={kw} className="inline-flex items-center gap-1.5 rounded-full border border-(--line) bg-(--field) px-3 py-1 text-xs font-bold">
                    {kw}
                    <button type="button" aria-label={`${kw} 키워드 삭제`} onClick={() => onRemoveKeyword(kw)} className="cursor-pointer text-(--sub)">✕</button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

function NoticeAndShippingSections({
  detail,
  noticeGroup,
  fieldErrors,
  onUpdateNoticeField,
  onUpdateShippingField,
}: Pick<Props, "detail" | "noticeGroup" | "fieldErrors" | "onUpdateNoticeField" | "onUpdateShippingField">) {
  const noticeFields = getNoticeFieldsForGroup(noticeGroup);
  const liveForbidden = findForbiddenReturnPhrases(detail.shippingPolicy.returnNotice);

  return (
    <>
      <div id="sec-notice" className="scroll-mt-24">
        <Card title={`6. 상품정보제공고시 · 인증정보 (${noticeGroup === "food" ? "사료·간식" : "의류·용품"})`}>
          <div className="grid gap-3">
            <Note strong>모든 필수 항목을 구체적으로 입력해야 하며, &lsquo;상세설명 참조&rsquo;·&lsquo;상세페이지 참조&rsquo; 입력은 차단돼요.</Note>
            <div className="grid gap-3 sm:grid-cols-2">
              {noticeFields.map((field) => {
                const value = detail.noticeInfo[field.key] ?? "";
                const hasRefPhrase = hasForbiddenReferenceNotice(value);
                const err =
                  fieldErrors[`notice.${field.key}`] ??
                  (hasRefPhrase ? "'상세설명 참조'·'상세페이지 참조'는 입력할 수 없어요. 구체적인 정보를 입력해 주세요." : undefined);

                return (
                  <div
                    key={field.key}
                    className={
                      field.key === "ingredients" ||
                      field.key === "careMethod" ||
                      field.key === "qualityAssurance" ||
                      field.key === "manufacturer"
                        ? "sm:col-span-2"
                        : ""
                    }
                  >
                    <label htmlFor={`notice-${field.key}`} className="mb-1.5 block text-xs text-(--sub)">
                      {field.label}{field.required ? " *" : " (선택)"}
                    </label>
                    <input
                      id={`notice-${field.key}`}
                      type="text"
                      value={value}
                      onChange={(e) => onUpdateNoticeField(field.key, e.target.value)}
                      placeholder={field.placeholder}
                      className={INPUT_CLASS}
                    />
                    <ErrorText id={`notice-${field.key}-error`}>{err}</ErrorText>
                  </div>
                );
              })}
            </div>
          </div>
        </Card>
      </div>

      <div id="sec-shipping" className="scroll-mt-24">
        <Card title="7. 배송 · 반품/교환 조건">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ship-courier" className="mb-1.5 block text-xs text-(--sub)">기본 택배사 *</label>
              <input
                id="ship-courier"
                type="text"
                value={detail.shippingPolicy.courier}
                onChange={(e) => onUpdateShippingField("courier", e.target.value)}
                placeholder={DEFAULT_SELLER_COURIER}
                className={INPUT_CLASS}
              />
              <ErrorText id="ship-courier-error">{fieldErrors.courier}</ErrorText>
            </div>
            <div>
              <label htmlFor="ship-fee" className="mb-1.5 block text-xs text-(--sub)">기본 배송비 (원)</label>
              <input
                id="ship-fee"
                type="number"
                min={0}
                value={detail.shippingPolicy.shippingFee}
                onChange={(e) => onUpdateShippingField("shippingFee", Number(e.target.value) || 0)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="ship-free-threshold" className="mb-1.5 block text-xs text-(--sub)">무료배송 기준 금액 (원)</label>
              <input
                id="ship-free-threshold"
                type="number"
                min={0}
                value={detail.shippingPolicy.freeThreshold}
                onChange={(e) => onUpdateShippingField("freeThreshold", Number(e.target.value) || 0)}
                className={INPUT_CLASS}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="ship-return-fee" className="mb-1.5 block text-xs text-(--sub)">반품비 (원)</label>
                <input id="ship-return-fee" type="number" min={0} value={detail.shippingPolicy.returnFee} onChange={(e) => onUpdateShippingField("returnFee", Number(e.target.value) || 0)} className={INPUT_CLASS} />
              </div>
              <div>
                <label htmlFor="ship-exchange-fee" className="mb-1.5 block text-xs text-(--sub)">교환비 (원)</label>
                <input id="ship-exchange-fee" type="number" min={0} value={detail.shippingPolicy.exchangeFee} onChange={(e) => onUpdateShippingField("exchangeFee", Number(e.target.value) || 0)} className={INPUT_CLASS} />
              </div>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="ship-return-notice" className="mb-1.5 block text-xs text-(--sub)">반품 · 교환 안내 문구</label>
              <textarea
                id="ship-return-notice"
                rows={3}
                value={detail.shippingPolicy.returnNotice}
                onChange={(e) => onUpdateShippingField("returnNotice", e.target.value)}
                placeholder="전자상거래법에 준수한 반품·교환 안내를 입력해 주세요."
                className="w-full rounded-[10px] border border-(--line) bg-(--field) p-3 text-sm outline-none focus:border-(--brand)"
              />
              {liveForbidden.length > 0 && (
                <p role="alert" className="mt-1 rounded-lg bg-danger-soft px-3 py-2 text-xs font-bold text-(--danger)">
                  법령 위반 위험 문구가 감지됐어요: {liveForbidden.join(", ")} (등록 전 수정 필요)
                </p>
              )}
              <ErrorText id="ship-return-notice-error">{fieldErrors.returnNotice}</ErrorText>
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}

export function ProductNoticeShippingSection(props: Props) {
  return (
    <>
      <KeywordsSection
        detail={props.detail}
        noticeGroup={props.noticeGroup}
        onAddTag={props.onAddTag}
        onRemoveTag={props.onRemoveTag}
        onAddKeyword={props.onAddKeyword}
        onRemoveKeyword={props.onRemoveKeyword}
      />
      <NoticeAndShippingSections
        detail={props.detail}
        noticeGroup={props.noticeGroup}
        fieldErrors={props.fieldErrors}
        onUpdateNoticeField={props.onUpdateNoticeField}
        onUpdateShippingField={props.onUpdateShippingField}
      />
    </>
  );
}
