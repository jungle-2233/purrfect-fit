"use client";

import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import { LoginAgain } from "@/components/LoginAgain";
import { useConfirm } from "@/components/useConfirm";
import { DOG_PROFILE_CHANGE } from "@/entities/pet/api";
import { withParticle } from "@/lib/particle";
import type { Measurement, PetChange } from "./changesApi";
import { createChangesStore, pickedOf } from "./changesStore";
import { measureOf, shortOf, titleOf } from "./changeText";
import { ChangeRow } from "./ChangeRow";
import { MeasureForm } from "./MeasureForm";
import { PurchaseAlert } from "./PurchaseAlert";
import { allergyKeyOf } from "./purchaseCheck";

type Props = {
  petId: string;
  sessionId: string;
  /** 바뀔 때마다 목록을 다시 읽는다. 답변이 올 때마다 새 값을 넘긴다. */
  refreshKey?: unknown;
  /** 목록을 다시 읽어 카드가 떴다. */
  onLoaded?: () => void;
  onApplied?: () => void;
};

const SUMMARY = "flex min-h-11 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden";

/** 대화에서 말한 변화를 확인하고 프로필에 저장하는 카드. 바뀐 내용이 없으면 아무것도 그리지 않는다. */
export function ProfileChangeCard(props: Props) {
  // 아이나 대화가 바뀌면 이전 아이의 값과 고른 항목을 남기지 않는다
  return <Changes key={`${props.petId}/${props.sessionId}`} {...props} />;
}

function Changes({ petId, sessionId, refreshKey, onLoaded, onApplied }: Props) {
  const [store] = useState(() =>
    createChangesStore({ petId, sessionId }, () => window.dispatchEvent(new Event(DOG_PROFILE_CHANGE))));
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const { confirm, dialog } = useConfirm();
  const [measured, setMeasured] = useState<Measurement | null>(null);
  const { remeasure, failures, isBusy } = state;
  // 조회 순서는 과거부터다. 새 실측을 맨 위에 두고 새 기록일 때만 접힌 카드를 다시 연다.
  const rows = [...state.rows].reverse();
  const picked = pickedOf(state);
  const hasUnsaved = rows.some(({ isSaved }) => !isSaved);
  const allergyKey = allergyKeyOf(rows);

  const announce = useEffectEvent(() => {
    if (rows.length || remeasure.length) onLoaded?.();
  });
  useEffect(() => void store.load().then(() => requestAnimationFrame(announce)), [store, refreshKey]);

  async function measure(measurement: Measurement) {
    const isApplied = await store.measure(measurement);
    if (isApplied) {
      setMeasured(measurement);
      onApplied?.();
    }
    return isApplied;
  }

  async function undo(change: PetChange) {
    const { changeId, kind, name } = change;
    const isAllergy = kind === "allergy";
    const isSure = isAllergy
      ? await confirm(`${name} 제한을 풀까요?`, "제한 풀기", {
        detail: `이번 대화에서 ${withParticle(name ?? "이 원료", "이", "가")} 든 상품도 다시 추천될 수 있어요. 알레르기가 아닌 게 확실할 때만 풀어 주세요.`,
        cancelLabel: "그대로 둘게요",
        icon: "!",
        isDanger: true,
      })
      : await confirm("잘못 말한 내용인가요?", "네, 뺄게요", { detail: titleOf(change), cancelLabel: "그대로 둘게요" });
    if (isSure) {
      await store.undo(changeId, isAllergy);
      onApplied?.();
    }
  }

  // 처음부터 못 불러왔으면 바뀐 내용이 있는지 알 수 없어 숨긴다. 다음 답변 때 다시 읽는다
  if (state.status !== "ready" || (!rows.length && !remeasure.length)) return null;

  return (
    <>
      <section aria-label="바뀐 내용" className="rounded-2xl bg-white/60 px-4 py-1.5 text-foreground">
        {rows.length > 0 && (
          <details key={rows[0].changeId} open className="group/rows">
            <summary className={SUMMARY}>
              <h3 className="shrink-0 text-[15px] font-bold">바뀐 내용 {rows.length}개</h3>
              <span className="min-w-0 flex-1 truncate text-[13px] text-foreground-muted">
                <span className="group-open/rows:hidden">{rows.map(shortOf).join(" · ")}</span>
              </span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-5 shrink-0 text-foreground-muted group-open/rows:rotate-180">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </summary>
            <ul className="mt-1">
              {rows.map((change) => (
                <ChangeRow
                  key={change.changeId}
                  change={change}
                  isPicked={picked.includes(change)}
                  failure={failures[change.changeId]}
                  isBusy={isBusy}
                  onToggle={() => store.toggle(change.changeId)}
                  onMeasure={measure}
                  onUndo={() => void undo(change)}
                />
              ))}
            </ul>
            {hasUnsaved && (
              <p className="text-[13px] leading-[1.5] text-foreground-muted">이번 대화에는 반영했어요. 다음에도 기억할 것만 저장해 주세요.</p>
            )}
            {hasUnsaved && (
              <button
                type="button"
                disabled={isBusy || !picked.length}
                onClick={() => void store.save().then(onApplied)}
                className="my-2 min-h-11 w-full rounded-full bg-brand px-5 text-[15px] font-bold text-white hover:bg-brand-hover disabled:opacity-60"
              >
                {isBusy ? "처리하는 중" : picked.length ? `${picked.length}개 프로필에 저장` : "저장할 내용을 골라 주세요"}
              </button>
            )}
          </details>
        )}
        {/* 바뀐 내용을 접어도 재측정 안내는 계속 보인다 */}
        {remeasure.map((kind) => (
          <details key={kind} className="group/measure my-1 rounded-xl bg-warn-soft px-3">
            <summary className={SUMMARY}>
              <h3 className="min-w-0 flex-1 text-[15px] font-bold">{measureOf(kind).label}를 다시 재 주세요</h3>
              <span className="shrink-0 rounded-full bg-white px-3 py-1.5 text-[13px] font-bold text-brand group-open/measure:hidden">입력</span>
              <span className="hidden shrink-0 text-[13px] font-bold text-brand group-open/measure:inline">접기</span>
            </summary>
            <div className="pb-3">
              <p className="mb-3 text-[13px] leading-[1.5]">
                {measured?.kind === kind
                  ? "체중이 달라지기 전에 잰 값이라 아직 확인이 필요해요. 다시 재서 알려 주세요."
                  : "체중만으로 치수를 짐작하지 않아서, 다시 재기 전까지는 전에 잰 값으로 봐요."}
              </p>
              <MeasureForm kind={kind} isBusy={isBusy} onSubmit={(measurement) => void measure(measurement)} />
            </div>
          </details>
        ))}
        {(state.error || state.needsLogin) && (
          <p role="alert" className="mt-2 text-[13px] leading-[1.5] font-bold text-danger">
            {state.needsLogin ? <LoginAgain /> : state.error}
          </p>
        )}
        {dialog}
      </section>
      {/* key가 같으면 답변이 와도 다시 조회하지 않고, 알레르기를 취소하면 사라진다 */}
      {allergyKey && <PurchaseAlert key={allergyKey} petId={petId} sessionId={sessionId} onLoaded={onLoaded} />}
    </>
  );
}
