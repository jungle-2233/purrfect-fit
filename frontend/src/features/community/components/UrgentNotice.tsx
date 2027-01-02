"use client";

import type { ReactNode } from "react";
import { fetchVets } from "../api";
import { useHospitalMap } from "../hooks/useHospitalMap";
import { useList } from "../hooks/useList";
import { mainButton, softButton } from "./styles";

/** 위험할 수 있는 말을 들었을 때 답변보다 먼저 보여 주는 병원 안내. 단골 병원이 닫았을 수 있어 24시간 병원을 함께 안내한다. reason은 왜 위험하다고 봤는지다. */
export function UrgentNotice({ hospitals, reason = "말씀하신 내용은 위험할 수 있어요." }: { hospitals: ReactNode; reason?: string }) {
  const vet = useList(fetchVets).items?.find(({ isRegular }) => isRegular);
  const { cardId, button, map } = useHospitalMap(hospitals);
  return (
    <>
      <section id={cardId} role="alert" className="scroll-mt-4 rounded-[22px] border-2 border-danger bg-danger-soft p-5">
        <h2 className="text-[21px] font-bold tracking-[-0.02em]">지금 바로 병원에 가세요</h2>
        <p className="mt-1.5 text-[15px] leading-[1.55] break-keep whitespace-pre-line">{reason}</p>
        <button {...button} className={`mt-4 w-full ${mainButton}`} />
        <p className="mt-2 text-[13px] break-keep text-foreground-muted">밤이나 휴일에는 &ldquo;24시간&rdquo;을 골라 주세요. 가기 전에 전화로 확인해 주세요.</p>
        {vet?.phone && (
          <>
            <a href={`tel:${vet.phone}`} className={`mt-3 w-full ${softButton}`}>단골 병원에 전화하기</a>
            <p className="mt-2 text-[13px] text-foreground-muted">{vet.name} · {vet.phone}</p>
          </>
        )}
      </section>
      {map}
    </>
  );
}
