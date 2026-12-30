"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ErrorText } from "@/components/Card";
import { createPlace } from "../../placeApi";
import type { SellerPlace, ServiceType } from "../../placeTypes";
import { CategoryChips } from "./CategoryChips";
import { InputField, plainButton, primaryButton } from "./fields";
import { useSave } from "./useSave";

/** 판매자가 아닌 계정이 가게를 만드는 첫 화면. 만들면 판매자센터가 열린다. */
export function PlaceRegisterCard({ onCreated }: { onCreated: (place: SellerPlace) => void }) {
  const [name, setName] = useState("");
  const [categories, setCategories] = useState<ServiceType[]>([]);
  const { isSaving, error, setError, save } = useSave();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (categories.length === 0) return setError("미용실과 호텔 중 하나 이상 골라 주세요.");
    if (!name.trim()) return setError("가게 이름을 적어 주세요.");
    save(async () => onCreated(await createPlace(name.trim(), categories)));
  }

  return (
    <form onSubmit={submit} className="grid w-full max-w-md gap-5 rounded-2xl border border-(--line) bg-white p-8">
      <div className="grid gap-1.5 text-center">
        <h1 className="text-xl font-extrabold text-foreground">가게를 등록해 볼까요?</h1>
        <p className="text-sm leading-6 text-(--sub)">
          먼저 비공개로 만들어져요. 나머지 정보를 채운 뒤 직접 공개하면 돼요.
        </p>
      </div>
      <CategoryChips value={categories} onChange={setCategories} />
      <InputField label="가게 이름" value={name} maxLength={50} onChange={(event) => setName(event.target.value)} />
      <ErrorText id="place-register-error">{error}</ErrorText>
      <div className="grid gap-2">
        <button type="submit" disabled={isSaving} className={primaryButton}>
          {isSaving ? "만드는 중" : "가게 만들기"}
        </button>
        <Link href="/" className={plainButton}>쇼핑몰로 가기</Link>
      </div>
    </form>
  );
}
