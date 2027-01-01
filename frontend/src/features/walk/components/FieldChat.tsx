import { useEffect, useRef, useState, type ReactNode } from "react";
import { useKeyboardRoom } from "../hooks/useKeyboardRoom";
import type { Line } from "../hooks/useWalkLive";
import type { LiveStatus, Refusal } from "../live";

const MAX_LENGTH = 100; // 백엔드 schemas.py의 Say와 같다
/** 여기에 초점이 있을 때 누른 엔터는 채팅을 열려는 것이 아니다. */
const USES_ENTER = "a, button, input, textarea, select, summary, dialog, [contenteditable]";
const TROUBLE: Record<Exclude<LiveStatus, "online">, string> = {
  connecting: "다른 친구들과 연결하는 중이에요.",
  elsewhere: "다른 창에서 이 들판을 열어서, 여기서는 연결이 끊겼어요.",
  closed: "연결이 끊겼어요. 새로고침해 주세요.",
};
const TOUCH = "땅을 누르면 그리로 뛰어가고, 옆으로 밀면 둘러봐요.";
const REFUSED: Record<Refusal, string> = {
  too_fast: "너무 빨리 보냈어요. 잠시 뒤에 다시 보내 주세요.",
  no_spot: "강아지가 아직 들판에 들어오는 중이에요. 조금 뒤에 다시 눌러 주세요.",
  no_throw: "아직 공을 가지고 놀고 있어요. 조금 뒤에 던져 주세요.",
  no_tug: "지금은 줄을 같이 당길 친구가 곁에 없어요.",
};

type Props = {
  status: LiveStatus;
  /** 지금 들어와 있는 친구들의 이름 */
  onlineNames: string[];
  lines: Line[];
  nameOf: (memberId: string) => string;
  refused: Refusal | null;
  /** 보냈으면 true */
  onSay: (text: string) => boolean;
  /** 3D 들판이 열렸는지. 열렸을 때만 움직이는 방법을 알려 준다. */
  isFieldOpen: boolean;
  /** 들판에서 하는 일의 버튼. 휴대폰에서는 채팅 버튼 옆, 컴퓨터에서는 오른쪽 아래 구석에 둔다. */
  children?: ReactNode;
};

/** 들판의 채팅. 엔터를 치면 열리고, 보내거나 Esc를 누르면 닫혀 다시 강아지를 움직일 수 있다. 컴퓨터에서는 화면의 왼쪽 아래 구석에 있고, 휴대폰에서는 쓰는 동안 키보드 바로 위에 붙는다. */
export function FieldChat({ status, onlineNames, lines, nameOf, refused, onSay, isFieldOpen, children }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const isAtEnd = useRef(true); // 지난 채팅을 올려 보는 중에는 새 말이 와도 그 자리에 둔다

  useEffect(() => {
    function open(event: KeyboardEvent) {
      const isLocked = document.pointerLockElement !== null; // 마우스로 둘러보는 중. 엔터를 누르면 커서도 돌아온다
      if (event.key !== "Enter" || event.isComposing || event.repeat || (!isLocked && (event.target as Element).closest?.(USES_ENTER))) return;
      event.preventDefault();
      if (isLocked) document.exitPointerLock();
      setIsOpen(true);
    }
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, []);

  useKeyboardRoom(isOpen);
  useEffect(() => {
    if (isOpen) input.current?.focus({ preventScroll: true }); // 칸이 키보드 위로 옮겨 가므로 화면을 내릴 필요가 없다
  }, [isOpen]);

  useEffect(() => {
    if (isAtEnd.current) log.current?.scrollTo(0, log.current.scrollHeight); // 새 말이 아래에 붙는다
  }, [lines, isOpen]);

  function send() {
    const text = draft.trim();
    if (text && !onSay(text)) return; // 연결이 끊겨 있으면 쓴 말을 남겨 둔다
    isAtEnd.current = true;
    setDraft("");
    setIsOpen(false);
  }

  return (
    <section data-over-field aria-label="들판 채팅" className="relative z-10 w-full self-end [grid-area:bottom] in-data-typing:fixed in-data-typing:inset-x-0 in-data-typing:top-(--chat-bottom) in-data-typing:-translate-y-full lg:fixed lg:bottom-6 lg:left-6 lg:max-w-[320px] lg:in-data-typing:bottom-auto lg:in-data-typing:left-0 lg:in-data-typing:max-w-none">
      <div ref={log} data-over-field role="log" aria-label="채팅" onScroll={({ currentTarget: { scrollTop, clientHeight, scrollHeight } }) => { isAtEnd.current = scrollHeight - scrollTop - clientHeight < 24; }}
        className="absolute inset-x-0 bottom-full mb-2 flex flex-col gap-1 overflow-y-auto overscroll-contain rounded-[20px] bg-foreground/60 px-4 py-3 text-[15px] leading-[1.45] text-white [scrollbar-color:rgb(255_255_255/0.5)_transparent] [scrollbar-width:thin] empty:hidden max-lg:max-h-[68px] in-data-typing:inset-x-4 in-data-typing:max-h-[38px] in-data-typing:py-2 lg:max-h-[220px] lg:in-data-typing:max-h-[38px]">
        {lines.map(({ id, memberId, text }) => (
          <p key={id} className="wrap-anywhere"><strong className="mr-1.5">{nameOf(memberId)}</strong>{text}</p>
        ))}
      </div>
      <div className="flex flex-col gap-2 rounded-[20px] bg-white/90 p-3 text-[14px] leading-[1.5] in-data-typing:rounded-none in-data-typing:bg-white">
        <p role="status" className={`px-1 text-foreground-muted ${status === "online" ? "in-data-typing:sr-only" : ""}`}>
          {status !== "online" ? TROUBLE[status]
            : onlineNames.length === 0 ? <>지금은 나만 들어와 있어요. {isFieldOpen && <span className="max-lg:hidden">다른 친구들은 혼자 놀고 있어요.</span>}</>
            : <>지금 들어와 있는 친구 <strong className="text-foreground">{onlineNames.join(", ")}</strong></>}
        </p>
        <div className="flex gap-2">
          {children && <div data-over-field className={`flex flex-2 gap-2 empty:hidden lg:fixed lg:right-6 lg:bottom-6 lg:w-[264px] lg:flex-wrap lg:rounded-[20px] lg:bg-white/80 lg:p-2.5 ${isOpen ? "max-lg:hidden" : ""}`}>{children}{isFieldOpen && <Keys />}</div>}
          {isOpen ? (
            <form onSubmit={(event) => { event.preventDefault(); send(); }}
              onBlur={({ currentTarget, relatedTarget }) => { if (!currentTarget.contains(relatedTarget)) setIsOpen(false); }}
              className="flex min-w-0 flex-1 gap-2">
              <input ref={input} value={draft} maxLength={MAX_LENGTH} enterKeyHint="send" autoComplete="off" aria-label="친구들에게 할 말" placeholder="친구들에게 할 말을 적어요"
                onChange={({ target }) => setDraft(target.value)}
                onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing) setIsOpen(false); }}
                className="min-h-11 min-w-0 flex-1 rounded-full border border-surface-border bg-white px-4 text-[16px]" />
              {/* 누르는 순간 글 칸이 초점을 잃으면(사파리) 보내기 전에 채팅이 닫힌다 */}
              <button onMouseDown={(event) => event.preventDefault()} className="min-h-11 shrink-0 rounded-full bg-brand px-5 font-bold text-white transition hover:bg-brand-hover disabled:opacity-60" disabled={status !== "online"}>보내기</button>
            </form>
          ) : (
            <button type="button" onClick={() => setIsOpen(true)} className="flex min-h-11 flex-1 items-center justify-between gap-1 rounded-full bg-surface px-4 font-bold whitespace-nowrap text-brand transition hover:bg-white max-lg:justify-center max-lg:px-3">
              채팅하기 <kbd className="font-sans text-[12px] font-semibold text-foreground-muted pointer-coarse:hidden">Enter</kbd>
            </button>
          )}
        </div>
        <p role="alert" className="px-1 text-[13px] font-bold text-danger empty:hidden">{refused && REFUSED[refused]}</p>
        {isOpen ? <p className={`px-1 text-[13px] text-foreground-muted ${lines.length > 0 ? "in-data-typing:sr-only" : ""}`}>지금 들어와 있는 친구에게만 보이고 저장되지 않아요.</p> : isFieldOpen && <p className="px-1 text-[13px] text-foreground-muted lg:hidden">{TOUCH}</p>}
      </div>
    </section>
  );
}

/** 강아지를 움직이는 방법. 컴퓨터의 구석에만 보인다. */
function Keys() {
  return (
    <p className="w-full px-1 text-[12px] leading-[1.5] text-foreground-muted max-lg:hidden">
      <span className="pointer-coarse:hidden"><b>W A S D</b> 뛰기 · <b>클릭</b> 마우스로 둘러보기<br /><b>Enter</b> 채팅 · <b>Esc</b> 마우스 풀기</span>
      <span className="hidden pointer-coarse:inline">{TOUCH}</span>
    </p>
  );
}
