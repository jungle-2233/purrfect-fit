"use client";

import { ErrorText } from "@/components/Card";
import { plainButton } from "./fields";
import { usePlace } from "./PlaceContext";
import { useSave } from "./useSave";

/** 가게를 불러오지 못하면 가게 사장님에게도 상품 메뉴가 보이므로, 이유를 알리고 다시 불러오게 한다. */
export function PlaceLoadNotice() {
  const { isUnknown, reload } = usePlace();
  const { isSaving, error, save } = useSave();
  if (!isUnknown) return null;

  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-(--line) bg-white p-5">
      <div className="grid gap-1">
        <p className="text-sm font-bold">가게 정보를 불러오지 못했어요</p>
        <p className="text-xs text-(--sub)">미용실·호텔을 등록했다면 다시 불러와 주세요.</p>
        <ErrorText id="place-load-error">{error}</ErrorText>
      </div>
      <button type="button" disabled={isSaving} onClick={() => save(reload)} className={plainButton}>
        {isSaving ? "불러오는 중" : "다시 시도"}
      </button>
    </section>
  );
}
