"use client";

import Link from "next/link";
import { useState } from "react";
import { Card, ErrorText, Note } from "@/components/Card";
import { useConfirm } from "@/components/useConfirm";
import { reviewPlace, setPlacePublic } from "../../placeApi";
import { placeTodos } from "../../placeTodos";
import type { SellerPlace } from "../../placeTypes";
import { SellerFrame } from "../SellerFrame";
import { SellerStatusBadge } from "../SellerStatusBadge";
import { plainButton, primaryButton } from "./fields";
import { HomeReservations } from "./HomeReservations";
import { usePlace } from "./PlaceContext";
import { useSave } from "./useSave";

/** 가게 계정의 홈. 공개 전에는 남은 일을, 공개한 뒤에는 고칠 곳을 보여 준다. */
export function PlaceHome({ place }: { place: SellerPlace }) {
  const { setPlace } = usePlace();
  const { confirm, dialog } = useConfirm();
  const { isSaving, error, save } = useSave();
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const todos = placeTodos(place);
  const left = todos.filter((todo) => todo.missing.length > 0).length;

  async function changePublic() {
    if (place.isActive) {
      const isOk = await confirm("가게를 비공개로 바꿀까요?", "비공개로 바꾸기", { detail: "적어 둔 정보는 그대로 남아요." });
      if (!isOk) return;
    }
    await save(async () => {
      if (!place.isActive && suggestions.length === 0) {
        // 점검은 제안일 뿐이라 실패하면 그대로 공개한다. 꼭 필요한 값은 서버가 공개할 때 다시 검사한다
        const found = await reviewPlace(place.placeId).catch(() => []);
        if (found.length > 0) return setSuggestions(found);
      }
      setPlace(await setPlacePublic(place.placeId, !place.isActive));
      setSuggestions([]);
    });
  }

  const title = place.isActive ? "가게를 공개했어요" : left > 0 ? `공개까지 ${left}개 남았어요` : "이제 공개할 수 있어요";

  return (
    <SellerFrame
      title={title}
      storeName={place.name}
      activeHref="/seller"
      actions={
        <button type="button" disabled={isSaving || (!place.isActive && left > 0)} onClick={changePublic}
          className={place.isActive ? plainButton : primaryButton}>
          {place.isActive ? "비공개로 바꾸기" : isSaving ? "확인하는 중" : suggestions.length > 0 ? "그대로 공개하기" : "공개하기"}
        </button>
      }
    >
      {dialog}
      <ErrorText id="place-public-error">{error}</ErrorText>
      {suggestions.length > 0 && (
        <div role="status" className="mb-3">
          <Card title="공개하기 전에 확인해 보세요">
            <Note strong>{suggestions.map((one) => `· ${one}`).join("\n")}</Note>
            <p className="mt-2 text-xs text-(--sub)">AI가 찾은 내용도 있어 틀릴 수 있어요. 문제가 없으면 그대로 공개해도 돼요.</p>
          </Card>
        </div>
      )}
      <HomeReservations isOpen={place.isActive} />
      <ul className="grid gap-3">
        {todos.map((todo) => {
          const isDone = todo.missing.length === 0;
          return (
            <li key={todo.href} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-(--line) bg-white p-5">
              <div className="grid gap-1">
                <h2 className="flex items-center gap-2 text-base font-bold">
                  {todo.label}
                  <SellerStatusBadge tone={isDone ? "safe" : "warn"} label={isDone ? "완료" : "필요"} />
                </h2>
                <p className="text-xs text-(--sub)">{isDone ? todo.detail : `더 필요해요: ${todo.missing.join(", ")}`}</p>
              </div>
              <Link href={todo.href} aria-label={`${todo.label} ${isDone ? "고치기" : "입력하기"}`} className={isDone ? plainButton : primaryButton}>
                {isDone ? "고치기" : "입력하기"}
              </Link>
            </li>
          );
        })}
      </ul>
    </SellerFrame>
  );
}
