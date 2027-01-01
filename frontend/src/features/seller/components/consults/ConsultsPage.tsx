"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Card, ErrorText, Note } from "@/components/Card";
import { elapsed } from "@/components/notifications/inbox";
import { answerDeadline, consultTitle, groupConsults, pastLabel } from "../../consults";
import { claimConsult, CONSULT_LIMIT, sendAnswer } from "../../consultsApi";
import type { VetConsult, VetConsults } from "../../consultTypes";
import { plainButton, primaryButton } from "../place/fields";
import { useSave } from "../place/useSave";
import { SellerFrame } from "../SellerFrame";
import { SellerStatusBadge } from "../SellerStatusBadge";
import { useConsults } from "./ConsultContext";
import { ConsultDetail } from "./ConsultDetail";

/** 병원 계정의 첫 화면. 주소에 상담 번호가 있으면 그 상담만 보여 준다. */
export function ConsultsPage({ consults }: { consults: VetConsults }) {
  const { hospitalName, now, isLoadFailed, reload } = useConsults();
  const openId = useSearchParams().get("consult");

  return (
    <SellerFrame title={hospitalName ? `${hospitalName} 건강 상담` : "건강 상담"} storeName={hospitalName} activeHref="/seller">
      <div className="grid max-w-3xl gap-4">
        {isLoadFailed && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-(--line) bg-white p-5 text-sm">
            <p>새 상담을 불러오지 못했어요. 지금 보이는 내용은 조금 전 것이에요.</p>
            <button type="button" onClick={reload} className={plainButton}>다시 불러오기</button>
          </div>
        )}
        {openId ? <OpenedConsult key={openId} consultId={openId} consults={consults} /> : <ConsultList consults={consults} now={now} />}
      </div>
    </SellerFrame>
  );
}

function OpenedConsult({ consultId, consults }: { consultId: string; consults: VetConsults }) {
  const { now, reload } = useConsults();
  const { isSaving, error, save } = useSave();
  const [message, setMessage] = useState<string>();
  const consult = [...consults.mine, ...consults.open].find((one) => one.consultId === consultId);

  async function run(work: () => Promise<unknown>, done: string) {
    let isDone = false;
    setMessage(undefined);
    await save(async () => {
      try {
        await work();
        setMessage(done);
        isDone = true;
      } finally {
        // 다른 병원이 먼저 맡았을 수 있어 실패해도 다시 불러온다
        await reload();
      }
    });
    return isDone;
  }

  return (
    <>
      <Link href="/seller" className="justify-self-start text-sm font-bold text-(--brand) hover:underline">← 상담 목록</Link>
      <p role="status" className="text-sm font-bold text-safe empty:hidden">{message}</p>
      <ErrorText id="consult-error">{error}</ErrorText>
      {consult ? (
        <ConsultDetail
          consult={consult}
          now={now}
          canClaim={!consult.isMine && consults.open.some((one) => one.consultId === consultId)}
          isSaving={isSaving}
          onClaim={() => run(() => claimConsult(consultId), "상담을 맡았어요. 5시간 안에 답해 주세요.")}
          onSend={(answer) => run(() => sendAnswer(consult, answer), "답변을 보냈어요.")}
        />
      ) : (
        <Card title="지금 볼 수 없는 상담이에요">
          <p className="text-sm text-(--sub)">다른 병원이 맡았거나 보호자가 지운 상담이에요. 목록에서 다른 상담을 골라 주세요.</p>
        </Card>
      )}
    </>
  );
}

function ConsultList({ consults, now }: { consults: VetConsults; now: number }) {
  const { writing, claimable, past } = groupConsults(consults);
  return (
    <>
      {writing.length > 0 && (
        <Card title={`답변할 상담 ${writing.length}`}>
          <Rows consults={writing} action="답변 쓰기" isMain>
            {(one) => <SellerStatusBadge tone="warn" label={answerDeadline(one.answerBy!, now)} />}
          </Rows>
        </Card>
      )}
      <Card title={`맡을 수 있는 상담 ${claimable.length}`}>
        {claimable.length === 0 && <p className="text-sm text-(--sub)">지금 맡을 수 있는 상담이 없어요.</p>}
        <Rows consults={claimable} action="열어 보기">
          {(one) => (
            <>
              <span className="text-xs text-(--sub)">{elapsed(one.sentAt, now)}</span>
              {one.isFromRegular && <SellerStatusBadge tone="safe" label="단골" />}
            </>
          )}
        </Rows>
      </Card>
      {past.length > 0 && (
        <Card title="지난 상담">
          <Rows consults={past} action="다시 보기">
            {(one) => <SellerStatusBadge tone="neutral" label={pastLabel(one)} />}
          </Rows>
        </Card>
      )}
      {(consults.mine.length >= CONSULT_LIMIT || consults.open.length >= CONSULT_LIMIT) && (
        <Note>목록마다 {CONSULT_LIMIT}건까지만 보여요.</Note>
      )}
    </>
  );
}

type RowsProps = { consults: VetConsult[]; action: string; isMain?: boolean; children: (consult: VetConsult) => ReactNode };

function Rows({ consults, action, isMain, children }: RowsProps) {
  return (
    <ul className="grid divide-y divide-(--line)">
      {consults.map((one) => (
        <li key={one.consultId} className="flex items-center justify-between gap-3 py-3">
          <div className="grid min-w-0 justify-items-start gap-1.5">
            <p className="text-sm font-bold">{consultTitle(one)}{one.followUp && " · 추가 질문"}</p>
            <p className="w-full truncate text-xs text-(--sub)">{one.followUp ?? one.question}</p>
            <div className="flex flex-wrap items-center gap-2">{children(one)}</div>
          </div>
          <Link href={`/seller?consult=${one.consultId}`} aria-label={`${consultTitle(one)} ${action}`}
            className={`${isMain ? primaryButton : plainButton} shrink-0`}>
            {action}
          </Link>
        </li>
      ))}
    </ul>
  );
}
