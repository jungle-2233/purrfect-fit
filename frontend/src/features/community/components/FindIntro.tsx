import type { Ref } from "react";
import { withParticle } from "@/lib/particle";
import { homeTitle, tagStyle } from "./styles";

type Props = {
  finds: string[];
  /** 찾은 글 수. 아직 찾는 중이거나 실패했으면 null */
  count: number | null;
  hasMore: boolean;
  isFailed: boolean;
  /** 비슷한 친구를 먼저 보여 주는 중이면 우리 아이 이름 */
  similarTo: string | null;
  titleRef: Ref<HTMLHeadingElement>;
  onBack: () => void;
  onDrop: (find: string) => void;
  onDropSimilar: () => void;
};

/** 말한 대로 찾은 화면의 왼쪽: 무엇을 찾았는지와 뺄 수 있는 조건 */
export function FindIntro({ finds, count, hasMore, isFailed, similarTo, titleRef, onBack, onDrop, onDropSimilar }: Props) {
  let result = "찾고 있어요";
  if (isFailed) result = "찾지 못했어요";
  else if (count === 0) result = "아직 없어요";
  else if (count !== null) result = hasMore ? `${count}개 넘게 있어요` : `${count}개 있어요`;
  return (
    <>
      <button type="button" onClick={onBack} className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-[14px] font-bold text-brand hover:underline">
        <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m15 6-6 6 6 6" /></svg>처음으로
      </button>
      <p className={tagStyle}>말한 대로 찾았어요</p>
      <h1 ref={titleRef} tabIndex={-1} aria-live="polite" className={`max-w-full wrap-anywhere ${homeTitle}`}>‘{finds.join(" · ")}’ 글이<br />{result}</h1>
      {similarTo && count !== 0 && <p className="text-[15px] leading-[1.55] break-keep text-foreground-muted">{withParticle(similarTo, "과", "와")} 견종이 같거나 몸무게가 비슷한 친구부터 보여 줘요.</p>}
      <ul aria-label="고른 조건" className="flex flex-wrap gap-2">
        {finds.map((find) => <Condition key={find} label={find} onDrop={() => onDrop(find)} />)}
        {similarTo && <Condition label="비슷한 친구 먼저" onDrop={onDropSimilar} />}
      </ul>
    </>
  );
}

function Condition({ label, onDrop }: { label: string; onDrop: () => void }) {
  return (
    <li className="inline-flex min-h-11 max-w-full items-center rounded-full bg-brand pl-4 text-[14px] font-bold text-white">
      <span className="truncate">{label}</span>
      <button type="button" aria-label={`${label} 조건 빼기`} onClick={onDrop} className="grid h-11 w-10 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-brand-hover">
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </li>
  );
}
