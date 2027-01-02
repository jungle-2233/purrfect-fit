"use client";

import { useState } from "react";
import { ErrorText } from "@/components/Card";
import { decideCorrection, type FitCorrection } from "../../correctionsApi";
import { PART_NAMES, partsOf } from "../../productForm";
import { InputField, plainButton, primaryButton } from "../place/fields";
import { useSave } from "../place/useSave";

/** 지금 치수와 제안을 견줘 보고 바꾸거나 그대로 둔다. */
export function CorrectionCard({ correction, onDecided }: { correction: FitCorrection; onDecided: (message: string) => void }) {
  const { correctionId, productName, evidence, part, proposed, row: current } = correction;
  const [row, setRow] = useState(part && proposed ? { ...current, [part]: proposed } : current);
  const { isSaving, error, save } = useSave();
  const name = `${productName} · ${current.label}`;

  function decide(next: typeof row | null) {
    void save(async () => {
      await decideCorrection(correctionId, next);
      onDecided(next ? `${name} 치수를 바꿨어요.` : `${name} 치수를 그대로 두었어요.`);
    });
  }

  return (
    <li aria-label={name} className="grid gap-3 py-4 first:pt-0 last:pb-0">
      <div>
        <h3 className="text-sm font-bold break-words">{name}</h3>
        <p className="mt-1 text-xs leading-5 text-(--sub)">
          {evidence}
          {!part && " 옷을 다시 재 보고, 다른 치수만 고쳐 주세요."}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {(part ? [part] : partsOf(correction.isShoes, "girth")).map((key) => (
          <div key={key} className="rounded-xl border border-(--line) p-3">
            <InputField label={part ? `${PART_NAMES[key]} 제안` : PART_NAMES[key]} unit="cm" maxLength={20} value={row[key]}
              onChange={(event) => setRow({ ...row, [key]: event.target.value })} />
            <p className="mt-2 text-xs text-(--sub)">지금 {current[key] ? `${current[key]}cm` : "비어 있음"}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <ErrorText id={`correction-error-${correctionId}`}>{error}</ErrorText>
        <button type="button" disabled={isSaving} onClick={() => decide(null)} className={plainButton}>그대로 두기</button>
        <button type="button" disabled={isSaving} onClick={() => decide(row)} className={primaryButton}>{isSaving ? "저장하는 중" : "이 치수로 바꾸기"}</button>
      </div>
    </li>
  );
}
