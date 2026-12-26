"use client";

import { Card, ErrorText, Note } from "@/components/Card";
import type { SellerNoticeGroup } from "../categories";
import type { SellerProductDetail, SellerProductOption, SellerProductSize } from "../types";

interface Props {
  detail: SellerProductDetail;
  noticeGroup: SellerNoticeGroup;
  fieldErrors: Record<string, string>;
  onAddSizeRow: () => void;
  onRemoveSizeRow: (index: number) => void;
  onUpdateSizeRow: (index: number, field: keyof SellerProductSize, rawValue: string) => void;
  onAddOptionRow: () => void;
  onRemoveOptionRow: (index: number) => void;
  onUpdateOptionRow: <K extends keyof SellerProductOption>(
    index: number,
    field: K,
    value: SellerProductOption[K],
  ) => void;
}

const SIZE_NUMERIC_COLUMNS: { key: keyof SellerProductSize; label: string }[] = [
  { key: "neckCm", label: "목둘레(cm)" },
  { key: "chestCm", label: "가슴둘레(cm)" },
  { key: "backCm", label: "등길이(cm)" },
  { key: "sleeveCm", label: "소매(cm)" },
  { key: "widthCm", label: "폭(cm)" },
];

function SizeTablePanel({
  sizes,
  error,
  onAddSizeRow,
  onRemoveSizeRow,
  onUpdateSizeRow,
}: {
  sizes: SellerProductSize[];
  error?: string;
  onAddSizeRow: () => void;
  onRemoveSizeRow: (index: number) => void;
  onUpdateSizeRow: (index: number, field: keyof SellerProductSize, rawValue: string) => void;
}) {
  return (
    <div className="grid gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">사이즈 실측표</h3>
        <button type="button" onClick={onAddSizeRow} className="cursor-pointer rounded-[10px] border border-(--line) bg-(--field) px-3 py-1.5 text-xs font-bold text-(--brand) hover:bg-(--chip)">
          + 사이즈 추가
        </button>
      </div>
      <Note>입력하지 않은 치수는 0으로 채우지 않고 빈 값(미기재)으로 저장돼요.</Note>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-(--line) text-(--sub)">
              <th className="py-2 pr-2 font-bold">사이즈</th>
              {SIZE_NUMERIC_COLUMNS.map((col) => (
                <th key={col.key} className="px-1.5 py-2 font-bold">{col.label}</th>
              ))}
              <th className="py-2 pl-2 text-right font-bold">삭제</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-(--line)">
            {sizes.map((size, index) => (
              <tr key={size.sizeId ?? `size-${index}`}>
                <td className="py-2 pr-2">
                  <input type="text" aria-label={`사이즈 ${index + 1} 라벨`} value={size.sizeLabel} onChange={(e) => onUpdateSizeRow(index, "sizeLabel", e.target.value)} placeholder="S" className="h-8 w-16 rounded-lg border border-(--line) bg-(--field) px-2 text-xs font-bold outline-none focus:border-(--brand)" />
                </td>
                {SIZE_NUMERIC_COLUMNS.map((col) => {
                  const val = size[col.key] as number | null;
                  return (
                    <td key={col.key} className="px-1.5 py-2">
                      <input type="number" step="0.1" min={0} aria-label={`${size.sizeLabel || index + 1} ${col.label}`} value={val === null ? "" : String(val)} onChange={(e) => onUpdateSizeRow(index, col.key, e.target.value)} placeholder="미기재" className="h-8 w-20 rounded-lg border border-(--line) bg-(--field) px-2 text-xs font-bold outline-none focus:border-(--brand) placeholder:font-normal" />
                    </td>
                  );
                })}
                <td className="py-2 pl-2 text-right">
                  <button type="button" onClick={() => onRemoveSizeRow(index)} className="cursor-pointer text-xs font-bold text-(--danger) hover:underline">삭제</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ErrorText id="prod-sizes-error">{error}</ErrorText>
    </div>
  );
}

function OptionListPanel({
  options,
  error,
  onAddOptionRow,
  onRemoveOptionRow,
  onUpdateOptionRow,
}: Pick<Props, "onAddOptionRow" | "onRemoveOptionRow" | "onUpdateOptionRow"> & {
  options: SellerProductOption[];
  error?: string;
}) {
  return (
    <div className="grid gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">판매 옵션 · 재고</h3>
        <button type="button" onClick={onAddOptionRow} className="cursor-pointer rounded-[10px] border border-(--line) bg-(--field) px-3 py-1.5 text-xs font-bold text-(--brand) hover:bg-(--chip)">
          + 옵션 추가
        </button>
      </div>
      <div className="grid gap-2">
        {options.length > 0 && (
          <div
            aria-hidden="true"
            className="hidden px-3 text-[11px] font-bold text-(--sub) sm:grid sm:grid-cols-[1.5fr_90px_100px_90px_48px] sm:gap-2"
          >
            <span>옵션명</span>
            <span>연결 사이즈</span>
            <span>추가금 (원)</span>
            <span>재고 (개)</span>
            <span className="text-right">삭제</span>
          </div>
        )}
        {options.map((option, index) => (
          <div key={option.optionId ?? `opt-${index}`} className="grid items-center gap-2 rounded-xl border border-(--line) bg-(--field) p-3 sm:grid-cols-[1.5fr_90px_100px_90px_48px]">
            <input type="text" aria-label={`옵션 ${index + 1} 이름`} value={option.name} onChange={(e) => onUpdateOptionRow(index, "name", e.target.value)} placeholder="예: 오트밀 / M" className="h-9 rounded-lg border border-(--line) bg-white px-2.5 text-xs font-bold outline-none focus:border-(--brand)" />
            <input type="text" aria-label={`옵션 ${index + 1} 사이즈 연결`} value={option.sizeLabel ?? ""} onChange={(e) => onUpdateOptionRow(index, "sizeLabel", e.target.value || null)} placeholder="사이즈" className="h-9 rounded-lg border border-(--line) bg-white px-2.5 text-xs font-bold outline-none focus:border-(--brand)" />
            <input type="number" aria-label={`옵션 ${index + 1} 추가금`} value={option.extraPrice} onChange={(e) => onUpdateOptionRow(index, "extraPrice", Number(e.target.value) || 0)} placeholder="추가금" className="h-9 rounded-lg border border-(--line) bg-white px-2.5 text-xs font-bold outline-none focus:border-(--brand)" />
            <input type="number" min={0} aria-label={`옵션 ${index + 1} 재고`} value={option.stock} onChange={(e) => onUpdateOptionRow(index, "stock", Math.max(0, Number(e.target.value) || 0))} placeholder="재고" className="h-9 rounded-lg border border-(--line) bg-white px-2.5 text-xs font-bold outline-none focus:border-(--brand)" />
            <button type="button" onClick={() => onRemoveOptionRow(index)} className="cursor-pointer text-right text-xs font-bold text-(--danger) hover:underline">삭제</button>
          </div>
        ))}
      </div>
      <ErrorText id="prod-options-error">{error}</ErrorText>
    </div>
  );
}

export function ProductSizeOptionCard(props: Props) {
  return (
    <div id="sec-sizes" className="scroll-mt-24">
      <Card title="3. 사이즈표 & 옵션 · 재고">
        <div className="grid gap-5">
          {props.noticeGroup === "clothes" && (
            <SizeTablePanel
              sizes={props.detail.sizes}
              error={props.fieldErrors.sizes}
              onAddSizeRow={props.onAddSizeRow}
              onRemoveSizeRow={props.onRemoveSizeRow}
              onUpdateSizeRow={props.onUpdateSizeRow}
            />
          )}
          <OptionListPanel
            options={props.detail.options}
            error={props.fieldErrors.options}
            onAddOptionRow={props.onAddOptionRow}
            onRemoveOptionRow={props.onRemoveOptionRow}
            onUpdateOptionRow={props.onUpdateOptionRow}
          />
        </div>
      </Card>
    </div>
  );
}
