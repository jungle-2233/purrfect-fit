"use client";

import Link from "next/link";
import { useState } from "react";
import { Card, ErrorText } from "@/components/Card";
import { oddCells, PART_NAMES, partsOf, toSizeTable, type Basis } from "../../productForm";
import { approveSizes } from "../../productsApi";
import type { SizeReview } from "../../productTypes";
import { plainButton, primaryButton } from "../place/fields";
import { useSave } from "../place/useSave";
import { basisLabel, BasisChips } from "./BasisChips";

/** AI가 읽은 값을 고치거나 빈칸을 채워 저장한다. 저장된 사이즈는 보기만 한다. */
export function SizeForm({ review, onSaved }: { review: SizeReview; onSaved: () => void }) {
  const { isShoes } = review;
  const isSaved = review.status === "saved";
  const parts = partsOf(isShoes);
  const [rows, setRows] = useState(review.rows);
  const [basis, setBasis] = useState<Basis>(review.measureType);
  const { isSaving, error, setError, save } = useSave();
  const odd = oddCells(rows);

  function submit() {
    const result = toSizeTable(rows, basis, isShoes);
    if ("error" in result) return setError(result.error);
    void save(async () => {
      await approveSizes(review.productId, result.table);
      onSaved();
    });
  }

  return (
    <Card title="사이즈표 (cm)">
      <table className="w-full table-fixed text-sm">
        <thead>
          <tr className="text-left text-xs text-(--sub)">
            <th scope="col" className="w-1/5 pb-2 font-normal">사이즈</th>
            {parts.map((part) => <th key={part} scope="col" className="pb-2 pl-2 font-normal">{PART_NAMES[part]}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.label}>
              <th scope="row" className="py-1 text-left font-bold break-words">{row.label}</th>
              {parts.map((part) => {
                const isOdd = odd.has(`${row.label}.${part}`);
                return (
                  <td key={part} className="py-1 pl-2">
                    <input value={row[part]} maxLength={20} disabled={isSaved} aria-label={`${row.label} ${PART_NAMES[part]}${isOdd ? ", 앞 사이즈보다 작아요" : ""}`}
                      onChange={(event) => setRows(rows.map((other, at) => (at === index ? { ...other, [part]: event.target.value } : other)))}
                      className={`h-10 w-full rounded-[10px] border px-2 font-bold focus-visible:outline-2 focus-visible:outline-(--brand) ${isOdd ? "border-warn bg-warn-soft" : "border-(--line) bg-(--field)"}`} />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {isSaved ? (
        <p className="mt-3 text-xs text-(--sub)">
          {review.measureType ? `${basisLabel(review.measureType, isShoes)}예요.` : "무엇을 잰 치수인지 몰라서 사이즈 추천이 \"모름\"으로 나와요."}
        </p>
      ) : (
        <>
          <p className="mt-2 mb-4 text-xs text-(--sub)">
            모르는 칸은 비워 두세요.{odd.size > 0 && " 노란 칸은 앞 사이즈보다 작아서 다시 봐 주세요."}
          </p>
          <BasisChips isShoes={isShoes} value={basis} onChange={setBasis} />
        </>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        <ErrorText id="size-form-error">{error}</ErrorText>
        {!isSaved && <p id="size-save-note" className="text-xs text-(--sub)">저장하면 고칠 수 없어요.</p>}
        <Link href="/seller#products" className={plainButton}>{isSaved ? "상품 목록으로" : "나중에 하기"}</Link>
        {!isSaved && <button type="button" disabled={isSaving} aria-describedby="size-save-note" onClick={submit} className={primaryButton}>{isSaving ? "저장하는 중" : "확인하고 저장"}</button>}
      </div>
    </Card>
  );
}
