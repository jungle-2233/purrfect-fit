import type { ReactNode } from "react";
import { Card, Note } from "@/components/Card";
import { useMockSession } from "@/entities/session/useMockSession";
import { answerDeadline, consultTitle, pastLabel } from "../../consults";
import type { VetConsult } from "../../consultTypes";
import { petFacts } from "../../petFacts";
import { dayOf } from "../../reservations";
import { primaryButton } from "../place/fields";
import { SellerStatusBadge } from "../SellerStatusBadge";
import { AnswerForm } from "./AnswerForm";

type Props = {
  consult: VetConsult;
  now: number;
  canClaim: boolean;
  isSaving: boolean;
  onClaim: () => void;
  /** 보냈으면 true */
  onSend: (answer: string) => Promise<boolean>;
};

/** 상담 하나를 물은 순서대로 보여 주고, 맨 아래에서 맡거나 답한다. */
export function ConsultDetail({ consult, now, canClaim, isSaving, onClaim, onSend }: Props) {
  const { pet, sentAt, answerBy } = consult;
  const { session, restoring } = useMockSession();
  return (
    <Card title={consultTitle(consult)}>
      <div className="grid gap-4">
        <div className="flex flex-wrap gap-2 empty:hidden">
          {answerBy && <SellerStatusBadge tone="warn" label={answerDeadline(answerBy, now)} />}
          {!answerBy && !canClaim && <SellerStatusBadge tone="neutral" label={pastLabel(consult)} />}
          {consult.isFromRegular && <SellerStatusBadge tone="safe" label="단골" />}
        </div>

        <section aria-label="강아지 정보" className="rounded-[10px] bg-(--field) px-4 py-3">
          <p className="mb-2 text-xs text-(--sub)">강아지 정보 (물어본 날 기준)</p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
            {petFacts(pet, dayOf(sentAt)).map(({ label, value }) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-(--sub)">{label}</dt>
                <dd className="font-bold break-words">{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <Said by="보호자 질문">{consult.question}</Said>
        <details className="rounded-[10px] border border-(--line) px-4 py-3 text-sm">
          <summary className="cursor-pointer text-xs font-bold text-(--sub)">보호자가 먼저 본 안내</summary>
          <p className="mt-2 leading-6 break-words whitespace-pre-line">{consult.aiAnswer}</p>
          {consult.aiSources.map(({ sourceId, title, url }) => (
            <a key={sourceId} href={url} target="_blank" rel="noreferrer" className="mt-2 block text-xs text-(--brand) underline">{title}</a>
          ))}
        </details>
        {consult.vetAnswer && <Said by={`${consult.vetName} 답변`}>{consult.vetAnswer}</Said>}
        {consult.followUp && <Said by="보호자 추가 질문">{consult.followUp}</Said>}
        {consult.followUpAnswer && <Said by={`${consult.followUpVetName} 추가 답변`}>{consult.followUpAnswer}</Said>}

        {canClaim && (
          <div className="grid gap-3">
            <Note>맡으면 5시간 동안 우리 병원만 답할 수 있어요.</Note>
            <button type="button" disabled={isSaving} onClick={onClaim} className={`${primaryButton} justify-self-end`}>
              {isSaving ? "맡는 중" : "이 상담 맡기"}
            </button>
          </div>
        )}
        {answerBy && !restoring && <AnswerForm key={consult.vetAnswer === null ? "first" : "follow-up"} userId={session?.userId} consult={consult} isSaving={isSaving} onSend={onSend} />}
      </div>
    </Card>
  );
}

function Said({ by, children }: { by: string; children: ReactNode }) {
  return (
    <section aria-label={by}>
      <p className="mb-1 text-xs text-(--sub)">{by}</p>
      <p className="text-sm leading-6 break-words whitespace-pre-line">{children}</p>
    </section>
  );
}
