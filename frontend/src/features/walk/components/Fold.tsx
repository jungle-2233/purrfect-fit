import { useId, type ReactNode } from "react";
import { letGo } from "./parts";

type Props = {
  heading?: "h1" | "h2";
  title: string;
  /** 제목 아래 작은 글 */
  note?: string;
  /** 제목 옆에 붙는 표시 */
  badge?: ReactNode;
  /** 여닫는 글쇠. 영어 대문자 하나 */
  letter?: string;
  isOpen: boolean;
  onToggle: () => void;
  className?: string;
  /** 컴퓨터에서 펼친 칸의 자리와 폭 */
  panelClassName: string;
  children: ReactNode;
};

/** 들판 위쪽에 접혀 있는 칸. 화살표를 누르면 아래로 펼쳐진다. 휴대폰에서는 화면 폭에 맞춰 펼친다. */
export function Fold({ heading: Heading = "h2", title, note, badge, letter, isOpen, onToggle, className = "", panelClassName, children }: Props) {
  const panel = useId();
  return (
    <>
      <Heading className={className}>
        <button type="button" data-over-field aria-expanded={isOpen} aria-controls={panel} aria-keyshortcuts={letter} onClick={(event) => { letGo(event); onToggle(); }}
          className="flex min-h-12 w-full items-center gap-2 rounded-[20px] bg-white/90 py-1.5 pr-3 pl-4 text-left text-[15px] font-normal leading-[1.3] text-foreground transition hover:bg-white aria-expanded:bg-white">
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5"><strong className="truncate">{title}</strong>{badge}</span>
            {note && <span className="block truncate text-[12px] text-foreground-muted">{note}</span>}
          </span>
          {letter && <kbd className="font-sans text-[12px] font-semibold text-foreground-muted pointer-coarse:hidden">{letter}</kbd>}
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
            className={`w-4 shrink-0 text-brand transition-transform motion-reduce:transition-none ${isOpen ? "rotate-180" : ""}`}><path d="m6 9 6 6 6-6" /></svg>
        </button>
      </Heading>
      <div id={panel} hidden={!isOpen} data-over-field={isOpen || undefined}
        className={`absolute inset-x-0 top-full mt-2 max-h-[calc(100dvh-190px)] overflow-y-auto overscroll-contain rounded-[20px] bg-white p-4 text-[14px] leading-[1.5] text-foreground shadow-lg [scrollbar-width:thin] lg:max-h-[calc(100dvh-290px)] ${panelClassName}`}>
        {children}
      </div>
    </>
  );
}
