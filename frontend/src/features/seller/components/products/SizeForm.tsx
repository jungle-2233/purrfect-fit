"use client";

import Link from "next/link";
import { useState } from "react";
import { Card, ErrorText } from "@/components/Card";
import { oddCells, partName, partsOf, showChestAs, toSizeTable, type Basis, type Chest } from "../../productForm";
import { approveSizes } from "../../productsApi";
import type { SizeReview } from "../../productTypes";
import { plainButton, primaryButton } from "../place/fields";
import { useSave } from "../place/useSave";
import { BasisChips } from "./BasisChips";
import { ChestChips, SizeNotes } from "./ChestChips";

/** AI가 읽은 값을 고치거나 빈칸을 채워 저장한다. 이미 저장한 사이즈도 고친다. */
export function SizeForm({ review, onSaved }: { review: SizeReview; onSaved: () => void }) {
  const { isShoes } = review;
  const isSaved = review.status === "saved";
  const [rows, setRows] = useState(review.rows);
  const [basis, setBasis] = useState<Basis>(review.measureType ?? (isSaved ? "unknown" : null));
  const [chest, setChest] = useState<Chest>("girth"); // 저장된 값과 AI가 읽은 값은 언제나 둘레다
  const parts = partsOf(isShoes, chest);
  const { isSaving, error, setError, save } = useSave();
  const odd = oddCells(rows);

  function changeChest(next: Chest) {
    setRows(showChestAs(next, rows, review.rows));
    setChest(next);
  }

  function submit() {
    const result = toSizeTable(rows, basis, isShoes, chest);
    if ("error" in result) return setError(result.error);
    void save(async () => {
      await approveSizes(review.productId, result.table);
      onSaved();
    });
  }

  return (
    <Card title="사이즈표 (cm)">
      {!isShoes && <ChestChips value={chest} onChange={changeChest} />}
      <table className="w-full table-fixed text-sm">
        <thead>
          <tr className="text-left text-xs text-(--sub)">
            <th scope="col" className="w-1/5 pb-2 font-normal">사이즈</th>
            {parts.map((part) => <th key={part} scope="col" className="pb-2 pl-2 font-normal">{partName(part, chest)}</th>)}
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
                    <input value={row[part]} maxLength={20} aria-label={`${row.label} ${partName(part, chest)}${isOdd ? ", 앞 사이즈보다 작아요" : ""}`}
                      onChange={(event) => setRows(rows.map((other, at) => (at === index ? { ...other, [part]: event.target.value } : other)))}
                      className={`h-10 w-full rounded-[10px] border px-2 font-bold focus-visible:outline-2 focus-visible:outline-(--brand) ${isOdd ? "border-warn bg-warn-soft" : "border-(--line) bg-(--field)"}`} />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-(--sub)">
        모르는 칸은 비워 두세요.{odd.size > 0 && " 노란 칸은 앞 사이즈보다 작아서 다시 봐 주세요."}
      </p>
      {!isShoes && <SizeNotes rows={rows} chest={chest} />}
      <div className="mt-4"><BasisChips isShoes={isShoes} value={basis} onChange={setBasis} /></div>
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        <ErrorText id="size-form-error">{error}</ErrorText>
        <Link href="/seller#products" className={plainButton}>{isSaved ? "상품 목록으로" : "나중에 하기"}</Link>
        <button type="button" disabled={isSaving} onClick={submit} className={primaryButton}>{isSaving ? "저장하는 중" : isSaved ? "고친 값 저장" : "확인하고 저장"}</button>
      </div>
    </Card>
  );
}
