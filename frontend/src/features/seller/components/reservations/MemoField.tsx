import { useState } from "react";
import { ErrorText } from "@/components/Card";
import { polishMemo } from "../../recordApi";
import { plainButton, primaryButton, TextArea } from "../place/fields";
import { useSave } from "../place/useSave";

type Props = { reservationId: string; memo: string; onChange: (memo: string) => void };

/** 짧은 메모. "다듬기"를 누를 때만 AI로 보내고, 사장님이 골라야 바뀐다. */
export function MemoField({ reservationId, memo, onChange }: Props) {
  const [polished, setPolished] = useState<{ from: string; text: string }>();
  const { isSaving, error, save } = useSave();
  const suggestion = polished?.from === memo ? polished.text : undefined; // 메모를 고치면 예전 글은 숨긴다

  return (
    <div className="grid gap-2">
      <TextArea label="메모" value={memo} maxLength={300} placeholder="예: 얌전히 잘 있었고 발톱도 짧게 깎았어요." onChange={(event) => onChange(event.target.value)} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" disabled={isSaving || !memo.trim()} className={plainButton}
          onClick={() => void save(async () => setPolished({ from: memo, text: await polishMemo(reservationId, memo) }))}>
          {isSaving ? "다듬는 중" : "AI로 다듬기"}
        </button>
        <p className="min-w-52 flex-1 text-xs leading-5 text-(--sub)">누르면 메모만 AI에 보내요. 상처, 식사 거부, 이름과 연락처는 여기에 적지 마세요.</p>
      </div>
      <ErrorText id="record-polish-error">{error}</ErrorText>
      {suggestion && (
        <div role="status" className="grid gap-2 rounded-xl border border-(--brand) bg-white p-3.5 text-sm">
          <p className="text-xs text-(--sub)">다듬은 글</p>
          <p className="break-words whitespace-pre-line">{suggestion}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => { onChange(suggestion); setPolished(undefined); }} className={primaryButton}>이 글로 바꾸기</button>
            <button type="button" onClick={() => setPolished(undefined)} className={plainButton}>그대로 두기</button>
          </div>
        </div>
      )}
    </div>
  );
}
