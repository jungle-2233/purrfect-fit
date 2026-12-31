import { useState } from "react";
import { dayText, timeText } from "../text";
import type { WalkNotice } from "../types";
import { mainButton } from "./parts";

/** 모임장이 참가자에게 보내는 글. 보내지 못하면 쓴 글을 그대로 둔다. */
export function NoticeForm({ isBusy, onNotify }: { isBusy: boolean; onNotify: (body: string, onDone: () => void) => void }) {
  const [text, setText] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onNotify(text.trim(), () => setText(""));
      }}
      className="flex flex-col gap-2.5"
    >
      <label htmlFor="walk-notice" className="text-[15px] font-bold">참가자에게 공지하기</label>
      <textarea id="walk-notice" rows={2} maxLength={200} value={text} readOnly={isBusy} onChange={(event) => setText(event.target.value)}
        aria-describedby="walk-notice-hint" placeholder="늦거나 만날 곳이 바뀌면 알려 주세요" className="resize-none rounded-2xl border border-surface-border bg-white px-4 py-3 text-[16px]" />
      <p id="walk-notice-hint" className="text-[13px] text-foreground-muted">보낸 뒤에는 고치거나 지울 수 없어요.</p>
      <button type="submit" disabled={isBusy || !text.trim()} className={mainButton}>공지 보내기</button>
    </form>
  );
}

/** 가장 새 공지만 펼쳐 두고 지난 공지는 접는다. */
export function NoticeList({ title, notices }: { title: string; notices: WalkNotice[] }) {
  const [newest, ...past] = notices;
  return (
    <section aria-labelledby="walk-notices" className="flex flex-col gap-2">
      <h2 id="walk-notices" className="text-[16px] font-bold">{title}</h2>
      <div aria-live="polite">{newest ? <NoticeText notice={newest} /> : <p className="text-[14px] text-foreground-muted">아직 공지가 없어요.</p>}</div>
      {past.length > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer content-center text-[14px] font-semibold text-brand">지난 공지 {past.length}개</summary>
          <div className="flex max-h-[240px] flex-col gap-3 overflow-y-auto">{past.map((notice) => <NoticeText key={notice.noticeId} notice={notice} />)}</div>
        </details>
      )}
    </section>
  );
}

function NoticeText({ notice }: { notice: WalkNotice }) {
  return (
    <p className="text-[15px] leading-[1.5] whitespace-pre-wrap wrap-anywhere">
      {notice.body}
      <time dateTime={notice.createdAt} className="block text-[13px] text-foreground-muted">{dayText(notice.createdAt)} {timeText(notice.createdAt)}</time>
    </p>
  );
}
