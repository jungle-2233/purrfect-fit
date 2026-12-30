import { useId, useLayoutEffect, useRef } from "react";
import { useReport } from "../hooks/useReport";
import { REPORT_DETAIL_MAX, REPORT_REASONS } from "../text";
import type { PenpalState, PenpalThread } from "../types";

interface ReportDialogProps {
  thread: PenpalThread;
  onClose: () => void;
  /** 신고를 보내고 완료 안내까지 닫았을 때 */
  onReported: (next: PenpalState) => void;
}

const BUTTON = "min-h-[52px] rounded-full px-3 text-[16px] font-bold disabled:opacity-60";

/** 신고하는 이유를 고르는 창. 보내면 같은 창에서 완료를 알린다. 모양은 components/useConfirm과 맞춘다. */
export function ReportDialog({ thread: { penpalId, status, dog }, onClose, onReported }: ReportDialogProps) {
  const { reason, setReason, detail, setDetail, isSending, sent, send, message } = useReport(penpalId);
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const description = useId();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={title}
      aria-describedby={description}
      onCancel={(event) => {
        event.preventDefault();
        if (sent) onReported(sent);
        else if (!isSending) onClose();
      }}
      className="m-auto w-[min(400px,92vw)] rounded-[30px] bg-white text-foreground shadow-2xl backdrop:bg-[#2a211e]/40"
    >
      <div className="flex flex-col gap-5 px-6 pt-7 pb-6 break-keep">
        <div className="text-center" role={sent ? "status" : undefined}>
          <span aria-hidden className={`mx-auto grid size-11 place-items-center rounded-full text-[22px] font-bold ${sent ? "bg-brand-soft text-brand" : "bg-danger-soft text-danger"}`}>{sent ? "✓" : "!"}</span>
          <h2 id={title} className="mt-3.5 text-[20px] leading-[1.4] font-bold tracking-[-0.02em]">{sent ? "신고를 보냈어요." : `${dog.name} 보호자를 신고할까요?`}</h2>
          <p id={description} className="mt-1 text-[15px] leading-[1.5] text-foreground-muted">
            {sent
              ? `${dog.name} 보호자와의 펜팔을 끝냈어요. 앞으로 다시 만나지 않아요.`
              : `운영팀이 지금까지의 편지를 확인해요. ${status === "ended" ? "" : "펜팔은 바로 끝나고 "}다시는 만나지 않아요.`}
          </p>
        </div>
        {sent ? (
          <button type="button" autoFocus onClick={() => onReported(sent)} className={`${BUTTON} bg-brand text-white hover:bg-brand-hover`}>목록으로 가기</button>
        ) : (
          <form noValidate className="flex flex-col gap-5" onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}>
            <fieldset disabled={isSending} className="flex min-w-0 flex-col gap-1.5">
              <legend className="mb-2 text-[14px] font-bold">어떤 점이 불편했나요?</legend>
              {REPORT_REASONS.map(({ code, label }) => (
                <label key={code} className="flex min-h-[46px] cursor-pointer items-center gap-2.5 rounded-[14px] bg-personalized px-3.5 text-[15px] font-medium hover:bg-surface-muted">
                  <input type="radio" name="reason" checked={reason === code} onChange={() => setReason(code)} className="size-5 shrink-0 accent-brand" />
                  {label}
                </label>
              ))}
              {reason === "other" && (
                <textarea value={detail} onChange={(event) => setDetail(event.target.value)} maxLength={REPORT_DETAIL_MAX} rows={3} aria-label="신고하는 이유"
                  placeholder="어떤 일이 있었는지 적어 주세요" className="resize-none rounded-[14px] border border-foreground-muted px-3.5 py-3 text-[16px] leading-[1.5]" />
              )}
            </fieldset>
            <p role="alert" className="text-center text-[13px] font-bold text-danger empty:hidden">{message}</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={isSending} onClick={onClose} className={`${BUTTON} bg-surface-muted text-brand hover:bg-brand-soft`}>취소</button>
              <button type="submit" disabled={isSending} className={`${BUTTON} bg-danger text-white hover:opacity-90`}>{isSending ? "보내는 중" : "신고하기"}</button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
