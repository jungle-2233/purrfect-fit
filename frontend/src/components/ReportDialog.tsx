import { useId, useLayoutEffect, useRef } from "react";
import { DETAIL_MAX, useReport, type ReportDraft } from "./useReport";

interface ReportDialogProps<Reason extends string, Result> {
  /** 신고할 보호자의 강아지 이름 */
  dogName: string;
  /** other("그 밖의 이유")를 고르면 어떤 일인지 꼭 적는다. */
  reasons: { code: Reason; label: string }[];
  /** 다른 이유를 골라도 어떤 일인지 적을 수 있는지 */
  canAlwaysWrite?: boolean;
  /** 보내기 전의 안내 */
  detail: string;
  /** 보낸 뒤의 안내와 버튼 */
  sentDetail: string;
  sentLabel: string;
  send: (draft: ReportDraft<Reason>) => Promise<Result>;
  /** 보내지 못했을 때의 안내 */
  failureText: (cause: unknown, fallback: string) => string;
  onClose: () => void;
  /** 신고를 보내고 완료 안내까지 닫았을 때 */
  onReported: (result: Result) => void;
}

const BUTTON = "min-h-[52px] rounded-full px-3 text-[16px] font-bold disabled:opacity-60";

/** 신고하는 이유를 고르는 창. 보내면 같은 창에서 완료를 알린다. 모양은 components/useConfirm과 맞춘다. */
export function ReportDialog<Reason extends string, Result>({ dogName, reasons, canAlwaysWrite = false, detail, sentDetail, sentLabel, onClose, onReported, ...sending }: ReportDialogProps<Reason, Result>) {
  const { reason, setReason, written, setWritten, isSending, sent, send, message } = useReport<Reason, Result>({ canAlwaysWrite, ...sending });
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
        if (sent) onReported(sent.result);
        else if (!isSending) onClose();
      }}
      className="m-auto w-[min(400px,92vw)] rounded-[30px] bg-white text-foreground shadow-2xl backdrop:bg-[#2a211e]/40"
    >
      <div className="flex flex-col gap-5 px-6 pt-7 pb-6 break-keep">
        <div className="text-center" role={sent ? "status" : undefined}>
          <span aria-hidden className={`mx-auto grid size-11 place-items-center rounded-full text-[22px] font-bold ${sent ? "bg-brand-soft text-brand" : "bg-danger-soft text-danger"}`}>{sent ? "✓" : "!"}</span>
          <h2 id={title} className="mt-3.5 text-[20px] leading-[1.4] font-bold tracking-[-0.02em]">{sent ? "신고를 보냈어요." : `${dogName} 보호자를 신고할까요?`}</h2>
          <p id={description} className="mt-1 text-[15px] leading-[1.5] text-foreground-muted">
            {sent ? sentDetail : detail}
          </p>
        </div>
        {sent ? (
          <button type="button" autoFocus onClick={() => onReported(sent.result)} className={`${BUTTON} bg-brand text-white hover:bg-brand-hover`}>{sentLabel}</button>
        ) : (
          <form noValidate className="flex flex-col gap-5" onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}>
            <fieldset disabled={isSending} className="flex min-w-0 flex-col gap-1.5">
              <legend className="mb-2 text-[14px] font-bold">어떤 점이 불편했나요?</legend>
              {reasons.map(({ code, label }) => (
                <label key={code} className="flex min-h-[46px] cursor-pointer items-center gap-2.5 rounded-[14px] bg-personalized px-3.5 text-[15px] font-medium hover:bg-surface-muted">
                  <input type="radio" name="reason" checked={reason === code} onChange={() => setReason(code)} className="size-5 shrink-0 accent-brand" />
                  {label}
                </label>
              ))}
              {(reason === "other" || (canAlwaysWrite && reason !== null)) && (
                <textarea value={written} onChange={(event) => setWritten(event.target.value)} maxLength={DETAIL_MAX} rows={3} aria-label="신고하는 이유"
                  placeholder={reason === "other" ? "어떤 일이 있었는지 적어 주세요" : "어떤 일이 있었는지 적어 주세요 (선택)"} className="resize-none rounded-[14px] border border-foreground-muted px-3.5 py-3 text-[16px] leading-[1.5]" />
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
