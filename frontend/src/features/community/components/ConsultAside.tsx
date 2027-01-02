import type { ReactNode } from "react";
import { ErrorText } from "@/components/Card";
import { fetchVets } from "../api";
import { dogFacts } from "../consultText";
import type { useConsult } from "../hooks/useConsult";
import { useHospitalMap } from "../hooks/useHospitalMap";
import { useList } from "../hooks/useList";
import type { Consult } from "../types";
import { cardStyle, mainButton, softButton } from "./styles";

/** 급할 때 바로 병원을 찾게 하는 안내 */
export function HurryCard({ hospitals }: { hospitals: ReactNode }) {
  const { cardId, button, map } = useHospitalMap(hospitals);
  return (
    <>
      <section id={cardId} className="scroll-mt-4 rounded-[22px] bg-danger-soft p-5">
        <h2 className="text-[17px] font-bold tracking-[-0.02em]">급하면 기다리지 마세요</h2>
        <p className="mt-1 text-[14px] break-keep text-foreground-muted">숨쉬기 힘들거나, 피를 토하거나, 축 늘어지거나, 배가 부풀면 바로 병원에 가세요.</p>
        <button {...button} className="mt-3.5 flex w-full cursor-pointer min-h-[46px] items-center justify-center rounded-full border border-danger bg-white px-5 text-[14px] font-bold text-danger hover:bg-danger-soft" />
      </section>
      {map}
    </>
  );
}

/** 보낼 내용을 보여 주고, 누르면 바로 보낸다. */
export function SendCard({ pet, consult: { turns, isAsking, isSending, sendError, send } }: { pet: Consult["pet"]; consult: ReturnType<typeof useConsult> }) {
  const { items: vets, isFailed } = useList(fetchVets);
  const regular = vets?.find(({ isRegular }) => isRegular);
  const button = (label: string, style: string, toEveryone: boolean) => (
    <button type="button" disabled={isAsking || isSending} onClick={() => void send(toEveryone)} className={`w-full ${style}`}>{label}</button>
  );
  return (
    <section className={cardStyle}>
      <h2 className="text-[18px] font-bold tracking-[-0.02em]">수의사에게도 물어볼까요?</h2>
      {isFailed ? <p role="alert" className="mt-1.5 text-[14px]">단골 병원을 확인하지 못했어요. 새로고침해 주세요.</p>
        : !vets ? <p role="status" className="mt-1.5 text-[14px] text-foreground-muted">단골 병원을 확인하는 중이에요.</p>
        : (
          <>
            <p className="mt-1.5 text-[14px] break-keep text-foreground-muted">
              {regular ? `${regular.name}에 먼저 보내요. 5시간 안에 맡지 않으면 공용 목록에도 올려요.` : "단골 병원이 없어서 바로 공용 목록에 올려요. 먼저 맡은 수의사가 답변해요."}
            </p>
            <div className="mt-3 rounded-2xl bg-personalized px-3.5 py-2.5 text-[13px]">
              <b>보낼 내용</b>
              <p tabIndex={0} aria-label="보낼 내용" className="max-h-[60px] overflow-y-auto wrap-anywhere whitespace-pre-line text-foreground-muted">{[...turns.map(({ text }) => text), dogFacts(pet)].filter(Boolean).join("\n")}</p>
            </div>
            <div className="mt-3 flex flex-col gap-2">
              {regular ? <>{button("단골 병원에 보내기", mainButton, false)}{button("다른 수의사에게도 질문 남기기", softButton, true)}</> : button("수의사에게 물어보기", mainButton, false)}
            </div>
            <ErrorText id="consult-send-error">{sendError}</ErrorText>
          </>
        )}
    </section>
  );
}
