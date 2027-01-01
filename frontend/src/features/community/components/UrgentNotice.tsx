"use client";

import Link from "next/link";
import { fetchVets } from "../api";
import { useList } from "../hooks/useList";
import { mainButton, softButton } from "./styles";

/** 위험할 수 있는 말을 들었을 때 답변보다 먼저 보여 주는 병원 안내. 단골 병원이 닫았을 수 있어 24시간 병원을 함께 안내한다. */
export function UrgentNotice() {
  const vet = useList(fetchVets).items?.find(({ isRegular }) => isRegular);
  return (
    <section role="alert" className="rounded-[22px] border-2 border-danger bg-danger-soft p-5">
      <h2 className="text-[21px] font-bold tracking-[-0.02em]">지금 바로 병원에 가세요</h2>
      <p className="mt-1 text-[14px] text-foreground-muted">말씀하신 내용은 위험할 수 있어요.</p>
      <Link href="/nearby" className={`mt-4 w-full ${mainButton}`}>24시간 동물병원 찾기</Link>
      <p className="mt-2 text-[13px] break-keep text-foreground-muted">내 주변에서 &ldquo;동물병원&rdquo;과 &ldquo;24시간&rdquo;을 골라 주세요. 가기 전에 전화로 확인해 주세요.</p>
      {vet?.phone && (
        <>
          <a href={`tel:${vet.phone}`} className={`mt-3 w-full ${softButton}`}>단골 병원에 전화하기</a>
          <p className="mt-2 text-[13px] text-foreground-muted">{vet.name} · {vet.phone}</p>
        </>
      )}
    </section>
  );
}
