import { useRef, useState } from "react";
import { HeaderMenu } from "@/components/HeaderMenu";
import { ReportDialog } from "@/components/ReportDialog";
import { failureText, reportPenpal } from "../api";
import { useEnding } from "../hooks/useEnding";
import { REPORT_REASONS } from "../text";
import type { PenpalState, PenpalThread } from "../types";

interface ThreadMenuProps {
  thread: PenpalThread;
  /** 펜팔이 끝나 편지함에서 사라졌을 때. notice는 편지함에 보여 줄 안내 */
  onEnded: (next: PenpalState, notice: string | null) => void;
}

const ITEM = "min-h-11 w-full cursor-pointer rounded-lg px-3 text-left text-[14px] hover:bg-surface-muted";

/** 대화창의 ⋯ 메뉴: 마치기(받은 첫 편지는 거절), 차단, 신고 */
export function ThreadMenu({ thread, onEnded }: ThreadMenuProps) {
  const [isReporting, setIsReporting] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const notice = `${thread.dog.name} 보호자와의 펜팔이 끝났어요`;
  const { end, block, error, dialog } = useEnding(thread, (next, isRejected) => onEnded(next, isRejected || thread.status === "ended" ? null : notice));

  /** 메뉴를 닫고 창을 연다. 창을 닫으면 초점이 ⋯ 버튼으로 돌아온다. */
  function pick(close: () => void, open: () => void) {
    box.current?.querySelector("button")?.focus();
    close();
    open();
  }

  return (
    <div ref={box} className="relative ml-auto shrink-0">
      <HeaderMenu label="펜팔 메뉴" button={<span aria-hidden className="grid size-11 place-items-center rounded-full bg-white/60 text-[22px] leading-none font-bold text-brand hover:bg-white">⋯</span>}>
        {(close) => (
          <>
            {thread.status !== "ended" && (
              <button type="button" onClick={() => pick(close, () => void end())} className={ITEM}>
                {thread.status === "waiting" && !thread.isFirstMine ? "편지 거절하기" : "펜팔 마치기"}
              </button>
            )}
            <button type="button" onClick={() => pick(close, () => void block())} className={ITEM}>차단하기</button>
            <button type="button" onClick={() => pick(close, () => setIsReporting(true))} className={`${ITEM} text-danger`}>신고하기</button>
          </>
        )}
      </HeaderMenu>
      <p role="alert" className="absolute top-full right-0 mt-1 w-max max-w-[260px] text-right text-[13px] font-bold text-danger empty:hidden">{error}</p>
      {dialog}
      {isReporting && (
        <ReportDialog dogName={thread.dog.name} reasons={REPORT_REASONS}
          detail={`운영팀이 지금까지의 편지를 확인해요. ${thread.status === "ended" ? "" : "펜팔은 바로 끝나고 "}다시는 만나지 않아요.`}
          sentDetail={`${thread.dog.name} 보호자와의 펜팔을 끝냈어요. 앞으로 다시 만나지 않아요.`} sentLabel="목록으로 가기"
          send={(draft) => reportPenpal(thread.penpalId, draft)} failureText={failureText}
          onClose={() => setIsReporting(false)} onReported={(next) => onEnded(next, null)} />
      )}
    </div>
  );
}
