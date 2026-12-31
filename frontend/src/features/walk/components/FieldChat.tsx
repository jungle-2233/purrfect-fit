import { useEffect, useRef, useState } from "react";
import type { Line } from "../hooks/useWalkLive";
import type { LiveStatus } from "../live";

const MAX_LENGTH = 100; // 백엔드 schemas.py의 Say와 같다
/** 여기에 초점이 있을 때 누른 엔터는 채팅을 열려는 것이 아니다. */
const USES_ENTER = "a, button, input, textarea, select, summary, dialog, [contenteditable]";
const TROUBLE: Record<Exclude<LiveStatus, "online">, string> = {
  connecting: "다른 친구들과 연결하는 중이에요.",
  elsewhere: "다른 창에서 이 들판을 열어서, 여기서는 연결이 끊겼어요.",
  closed: "연결이 끊겼어요. 새로고침해 주세요.",
};

type Props = {
  status: LiveStatus;
  /** 지금 들어와 있는 친구들의 이름 */
  onlineNames: string[];
  lines: Line[];
  nameOf: (memberId: string) => string;
  isTooFast: boolean;
  /** 보냈으면 true */
  onSay: (text: string) => boolean;
  /** 3D 들판이 열렸는지. 열렸을 때만 움직이는 방법을 알려 준다. */
  isFieldOpen: boolean;
};

/** 들판의 채팅. 엔터를 치면 열리고, 보내거나 Esc를 누르면 닫혀 다시 강아지를 움직일 수 있다. */
export function FieldChat({ status, onlineNames, lines, nameOf, isTooFast, onSay, isFieldOpen }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function open(event: KeyboardEvent) {
      if (event.key !== "Enter" || event.isComposing || event.repeat || (event.target as Element).closest?.(USES_ENTER)) return;
      event.preventDefault();
      setIsOpen(true);
    }
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, []);

  useEffect(() => {
    if (isOpen) input.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    log.current?.scrollTo(0, log.current.scrollHeight); // 새 말이 아래에 붙는다
  }, [lines, isOpen]);

  function send() {
    const text = draft.trim();
    if (text && !onSay(text)) return; // 연결이 끊겨 있으면 쓴 말을 남겨 둔다
    setDraft("");
    setIsOpen(false);
  }

  return (
    <section data-over-field aria-label="들판 채팅" className="relative z-10 w-full self-end [grid-area:bottom] lg:max-w-[400px]">
      <div ref={log} role="log" aria-label="채팅" className={`absolute inset-x-0 bottom-full mb-2 flex flex-col gap-1 overflow-y-auto overscroll-contain rounded-[20px] bg-foreground/60 px-4 py-3 text-[15px] leading-[1.45] text-white empty:hidden ${isOpen ? "max-h-[220px]" : "pointer-events-none max-h-[104px] [scrollbar-width:none]"}`}>
        {lines.map(({ id, memberId, text }) => (
          <p key={id} className="wrap-anywhere"><strong className="mr-1.5">{nameOf(memberId)}</strong>{text}</p>
        ))}
      </div>
      <div className="flex flex-col gap-2 rounded-[20px] bg-white/90 p-3 text-[14px] leading-[1.5]">
        <p role="status" className="px-1 text-foreground-muted">
          {status !== "online" ? TROUBLE[status]
            : onlineNames.length === 0 ? isFieldOpen ? "지금은 나만 들어와 있어요. 다른 친구들은 혼자 놀고 있어요." : "지금은 나만 들어와 있어요."
            : <>지금 들어와 있는 친구 <strong className="text-foreground">{onlineNames.join(", ")}</strong></>}
        </p>
        {isOpen ? (
          <form onSubmit={(event) => { event.preventDefault(); send(); }}
            onBlur={({ currentTarget, relatedTarget }) => { if (!currentTarget.contains(relatedTarget)) setIsOpen(false); }}
            className="flex gap-2">
            <input ref={input} value={draft} maxLength={MAX_LENGTH} enterKeyHint="send" autoComplete="off" aria-label="친구들에게 할 말" placeholder="친구들에게 할 말을 적어요"
              onChange={({ target }) => setDraft(target.value)}
              onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing) setIsOpen(false); }}
              className="min-h-11 min-w-0 flex-1 rounded-full border border-surface-border bg-white px-4 text-[16px]" />
            <button className="min-h-11 rounded-full bg-brand px-5 font-bold text-white transition hover:bg-brand-hover disabled:opacity-60" disabled={status !== "online"}>보내기</button>
          </form>
        ) : (
          <button type="button" onClick={() => setIsOpen(true)} className="flex min-h-11 items-center justify-between rounded-full bg-surface px-4 font-bold text-brand transition hover:bg-white">
            채팅하기 <kbd className="font-sans text-[12px] font-semibold text-foreground-muted pointer-coarse:hidden">Enter</kbd>
          </button>
        )}
        <p role="alert" className="px-1 text-[13px] font-bold text-danger empty:hidden">{isTooFast && "너무 빨리 보냈어요. 잠시 뒤에 다시 보내 주세요."}</p>
        {isOpen ? <p className="px-1 text-[13px] text-foreground-muted">지금 들어와 있는 친구에게만 보이고 저장되지 않아요.</p> : isFieldOpen && <Controls />}
      </div>
    </section>
  );
}

/** 강아지를 움직이는 방법 */
function Controls() {
  return (
    <p className="px-1 text-[13px] text-foreground-muted">
      <span className="pointer-coarse:hidden"><b>W A S D</b>로 뛰고, 들판을 누른 뒤 마우스를 움직이면 둘러봐요. <b>Esc</b>를 누르면 마우스가 풀려요.</span>
      <span className="hidden pointer-coarse:inline">땅을 누르면 그리로 뛰어가고, 옆으로 밀면 둘러봐요.</span>
    </p>
  );
}
