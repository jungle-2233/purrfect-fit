"use client";

import Image from "next/image";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { judge } from "../ingredients";
import type { Snack } from "../types";
import { tableNotes } from "../verdictText";
import { IngredientTable } from "./IngredientTable";
import { VerdictCard } from "./VerdictCard";

export function AllergyCheck({ snack }: { snack: Snack }) {
  const state = useDogProfile();

  if (state.status === "loading") return <p role="status">알레르기를 확인하는 중이에요.</p>;
  if (state.status === "failed") return <p role="alert">강아지 알레르기를 불러오지 못했어요. 새로고침해 주세요.</p>;

  const { dog } = state;
  const { verdict, rows } = judge(snack.rawIngredients, dog);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
      <section aria-labelledby="snack-name" className="grid items-start gap-8 rounded-[20px] bg-white p-5 md:grid-cols-2 md:p-6 lg:col-span-2">
        <div className="relative flex h-[280px] items-center justify-center overflow-hidden rounded-2xl border border-(--line) bg-(--notice) text-[13px] text-(--sub) md:h-[400px]">
          {snack.imageUrl ? (
            <Image src={snack.imageUrl} alt={snack.name} fill priority sizes="(min-width:768px) 560px, 100vw" className="bg-white object-contain" />
          ) : (
            "예시 상품 사진"
          )}
        </div>
        <div>
          <p className="text-[13px] font-bold text-(--sub)">간식 · {snack.brand}</p>
          <h1 id="snack-name" className="mt-1 text-[28px] leading-10 font-bold">{snack.name}</h1>
          <p className="mt-1 border-b border-(--line) pb-4 text-2xl font-bold">{snack.price.toLocaleString("ko-KR")}원</p>
          <p className="my-4 flex items-center gap-10 text-[13px] font-bold">
            용량 <span className="rounded-full bg-(--brand) px-4 py-1.5 text-white">{snack.volume}</span>
          </p>
          <VerdictCard verdict={verdict} dog={dog} />
        </div>
      </section>
      <section aria-labelledby="raw-ingredients" className="rounded-[20px] bg-white p-6">
        <h2 id="raw-ingredients" className="mb-2 text-sm font-bold">상품에 적힌 원료</h2>
        <p className="text-[13px] leading-[21px] text-(--sub)">{snack.rawIngredients ?? "적혀 있지 않아요."}</p>
      </section>
      <IngredientTable rows={rows} dogName={dog?.name ?? "우리 아이"} note={tableNotes[verdict.status]} />
    </div>
  );
}
