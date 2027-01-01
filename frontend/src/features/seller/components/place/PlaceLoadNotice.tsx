"use client";

import { ErrorText } from "@/components/Card";
import { useConsults } from "../consults/ConsultContext";
import { plainButton } from "./fields";
import { usePlace } from "./PlaceContext";
import { useSave } from "./useSave";

/** 가게나 병원인지 확인하지 못하면 사장님에게도 상품 메뉴가 보이므로, 이유를 알리고 다시 불러오게 한다. */
export function PlaceLoadNotice() {
  const place = usePlace();
  const { consults, reload } = useConsults();
  const { isSaving, error, save } = useSave();
  if (!place.isUnknown && consults !== undefined) return null;

  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-(--line) bg-white p-5">
      <div className="grid gap-1">
        <p className="text-sm font-bold">가게 정보를 불러오지 못했어요</p>
        <p className="text-xs text-(--sub)">미용실·호텔을 등록했거나 동물병원 계정이라면 다시 불러와 주세요.</p>
        <ErrorText id="place-load-error">{error}</ErrorText>
      </div>
      <button type="button" disabled={isSaving} onClick={() => save(async () => {
        if (place.isUnknown) await place.reload();
        if (consults === undefined) await reload();
      })} className={plainButton}>
        {isSaving ? "불러오는 중" : "다시 시도"}
      </button>
    </section>
  );
}
