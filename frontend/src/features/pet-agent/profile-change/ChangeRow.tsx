import Link from "next/link";
import { useState } from "react";
import type { Measurement, PetChange } from "./changesApi";
import { isMeasure, titleOf } from "./changeText";
import { MeasureForm } from "./MeasureForm";

type Props = {
  change: PetChange;
  isPicked: boolean;
  failure?: string;
  isBusy: boolean;
  onToggle: () => void;
  onMeasure: (measurement: Measurement) => Promise<boolean>;
  onUndo: () => void;
};

const ICON_BUTTON = "grid size-11 shrink-0 place-items-center rounded-full text-foreground-muted hover:bg-surface-muted hover:text-brand disabled:opacity-60";
const ICON = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, className: "size-[18px]" } as const;

/** 바뀐 내용 한 줄: 저장할지 고르고, 잘못 말한 것을 바로잡는다. */
export function ChangeRow({ change, isPicked, failure, isBusy, onToggle, onMeasure, onUndo }: Props) {
  const [isEditing, setIsEditing] = useState(false);
  const title = titleOf(change);
  const isSavedAllergy = change.isSaved && (change.kind === "allergy" || change.kind === "no_allergy");
  // 저장한 치수는 맞는 값을 먼저 저장해야 해서 고치기만 둔다
  const canUndo = !isSavedAllergy && !(change.isSaved && isMeasure(change));

  return (
    <li className="border-t border-surface-border py-0.5 first:border-t-0">
      <div className="flex min-h-11 items-center">
        {change.isSaved ? (
          <p className="flex min-w-0 flex-1 items-center gap-2 text-[15px]">
            <span className="min-w-0 wrap-anywhere">{title}</span>
            <span className="shrink-0 rounded-full bg-safe-soft px-2 py-0.5 text-[12px] font-bold text-safe">저장됨</span>
          </p>
        ) : (
          <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 text-[15px]">
            <input type="checkbox" className="size-5 shrink-0 accent-brand" checked={isPicked} disabled={isBusy} onChange={onToggle} />
            <span className="min-w-0 wrap-anywhere">{title}</span>
          </label>
        )}
        {isMeasure(change) && (
          <button type="button" className={ICON_BUTTON} disabled={isBusy} aria-label={`${title} 값 고치기`} title="값 고치기" aria-expanded={isEditing} onClick={() => setIsEditing(!isEditing)}>
            <svg {...ICON}><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></svg>
          </button>
        )}
        {canUndo && (
          <button type="button" className={ICON_BUTTON} disabled={isBusy} aria-label={`${title} 잘못 말했어요`} title="잘못 말했어요" onClick={onUndo}>
            <svg {...ICON}><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        )}
        {isSavedAllergy && (
          <Link href="/dog-profile" className="flex min-h-11 shrink-0 items-center px-1 text-[13px] font-bold text-foreground-muted underline underline-offset-4 hover:text-brand">
            프로필에서 고치기
          </Link>
        )}
      </div>
      {failure && !change.isSaved && (
        <p role="alert" className="mb-2 rounded-[10px] bg-danger-soft px-3 py-2 text-[13px] leading-[1.5] text-danger">
          <strong className="block">프로필에 저장하지 못했어요.</strong>
          {failure}
          <span className="block text-foreground">이번 대화에서는 계속 이 내용으로 봐요.</span>
        </p>
      )}
      {isEditing && isMeasure(change) && (
        <div className="mb-2 rounded-xl bg-surface p-3">
          <MeasureForm
            kind={change.kind}
            start={change}
            isBusy={isBusy}
            onCancel={() => setIsEditing(false)}
            onSubmit={async (measurement) => {
              if (await onMeasure(measurement)) setIsEditing(false);
            }}
          />
        </div>
      )}
    </li>
  );
}
