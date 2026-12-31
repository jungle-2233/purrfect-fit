"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { ErrorText } from "@/components/Card";
import type { DogProfile } from "@/entities/pet/types";
import { toDateString, toDotDate } from "@/lib/date";
import { addCareRecord, fetchCareRecords } from "../api";
import { useList } from "../hooks/useList";
import { useSubmit } from "../hooks/useSubmit";
import { CARE_KINDS } from "../text";
import { MyPetCard, MyRow } from "./MyPetCard";
import { fieldStyle, mainButton, softButton } from "./styles";

/** 나만 보는 케어 기록. 몸무게는 강아지 프로필의 값을 그대로 보여 준다. */
export function CareRecords({ dog }: { dog: DogProfile }) {
  const { petId } = dog;
  const { items, isFailed, setItems } = useList(useCallback(() => fetchCareRecords(petId), [petId]));
  const [isAdding, setIsAdding] = useState(false);
  const { isSaving, error, submit } = useSubmit();
  const today = toDateString(new Date());

  async function save(form: FormData) {
    const isSaved = await submit(async () => setItems(await addCareRecord(petId, String(form.get("kind")), String(form.get("date")))));
    if (isSaved) setIsAdding(false);
  }

  return (
    <MyPetCard dog={dog} title="내 케어 기록" note="나만 보여요">
      <ul>
        <MyRow label="몸무게" value={dog.weightKg === null ? <Link href="/dog-profile" className="underline">입력하기</Link> : `${dog.weightKg}kg`} />
        {items?.map(({ recordId, kind, date }) => <MyRow key={recordId} label={kind} value={toDotDate(date)} />)}
      </ul>
      {isFailed && <p role="alert" className="text-[14px]">기록을 불러오지 못했어요.</p>}
      {isAdding ? (
        <form className="mt-2 flex flex-col gap-2.5" onSubmit={(event) => { event.preventDefault(); void save(new FormData(event.currentTarget)); }}>
          <label className="text-[14px] font-bold">종류<select name="kind" className={`mt-1 font-normal ${fieldStyle}`}>{CARE_KINDS.map((kind) => <option key={kind}>{kind}</option>)}</select></label>
          <label className="text-[14px] font-bold">날짜<input type="date" name="date" required max={today} defaultValue={today} className={`mt-1 font-normal ${fieldStyle}`} /></label>
          <ErrorText id="care-error">{error}</ErrorText>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setIsAdding(false)} className={softButton}>취소</button>
            <button type="submit" disabled={isSaving} className={mainButton}>{isSaving ? "저장 중" : "저장"}</button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setIsAdding(true)} className={`mt-2 w-full ${softButton}`}>기록하기</button>
      )}
    </MyPetCard>
  );
}
