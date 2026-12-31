import { bubbleText, type replacementState } from "../talkView";
import type { Turn } from "../talkStore";

interface TalkBubbleProps {
  turn: Turn;
  replacement: ReturnType<typeof replacementState>;
  /** 상품 대신 전체 대화를 펼쳤는지 */
  isOpen: boolean;
  /** 대화 안에 프로필에 저장할 변화가 있는지 */
  hasChange: boolean;
  onToggle: () => void;
}

/** 휴대폰에서 고정된 강아지 옆의 최근 답변. 누르면 아래 칸이 상품과 전체 대화 사이를 오간다. */
export function TalkBubble({ turn, replacement, isOpen, hasChange, onToggle }: TalkBubbleProps) {
  return (
    <div className="relative w-full rounded-[18px] rounded-bl-[4px] bg-white px-3.5 py-2.5 focus-within:ring-2 focus-within:ring-brand">
      <p role={isOpen ? undefined : "status"} className="line-clamp-3 break-keep wrap-anywhere text-[14px] font-bold leading-[1.45] text-foreground group-has-[form_input:focus]/flow:line-clamp-1">
        {bubbleText(turn, replacement)}
      </p>
      {/* 버튼을 말풍선 전체로 넓혀 어디를 눌러도 열리게 한다 */}
      <button type="button" aria-expanded={isOpen} onClick={onToggle}
        className="mt-0.5 flex items-center gap-1 text-[13px] text-foreground-muted outline-none after:absolute after:inset-0 group-has-[form_input:focus]/flow:sr-only group-has-[form_input:focus]/flow:after:hidden">
        {isOpen ? "상품 보기" : hasChange ? "바뀐 내용 보기" : "전체 대화 보기"}
        <svg aria-hidden viewBox="0 0 16 16" className={`size-3.5 ${isOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
    </div>
  );
}
