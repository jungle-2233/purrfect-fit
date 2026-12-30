"use client";

import Link from "next/link";
import { ErrorText } from "@/components/Card";
import { useConfirm } from "@/components/useConfirm";
import { setPlacePublic } from "../../placeApi";
import { placeTodos } from "../../placeTodos";
import type { SellerPlace } from "../../placeTypes";
import { SellerFrame } from "../SellerFrame";
import { SellerStatusBadge } from "../SellerStatusBadge";
import { plainButton, primaryButton } from "./fields";
import { usePlace } from "./PlaceContext";
import { useSave } from "./useSave";

/** 가게 계정의 홈. 공개 전에는 남은 일을, 공개한 뒤에는 고칠 곳을 보여 준다. */
export function PlaceHome({ place }: { place: SellerPlace }) {
  const { setPlace } = usePlace();
  const { confirm, dialog } = useConfirm();
  const { isSaving, error, save } = useSave();
  const todos = placeTodos(place);
  const left = todos.filter((todo) => todo.missing.length > 0).length;

  async function changePublic() {
    if (place.isActive) {
      const isOk = await confirm("가게를 비공개로 바꿀까요?", "비공개로 바꾸기", { detail: "적어 둔 정보는 그대로 남아요." });
      if (!isOk) return;
    }
    await save(async () => setPlace(await setPlacePublic(place.placeId, !place.isActive)));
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
          {place.isActive ? "비공개로 바꾸기" : "공개하기"}
        </button>
      }
    >
      {dialog}
      <ErrorText id="place-public-error">{error}</ErrorText>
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
