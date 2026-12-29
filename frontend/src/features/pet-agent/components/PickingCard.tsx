import type { TurnProgress } from "../shoppingApi";
import { progressKey } from "../talkStore";

const DOT = "size-[9px] animate-bounce rounded-full bg-brand motion-reduce:animate-none";

const LABEL = { changeChecked: "알려주신 변화 확인", catalogChecked: "상품 조회" };

function progressLabel(event: TurnProgress) {
  if (typeof event === "string") return LABEL[event];
  return event.kind === "changeChecked"
    ? `${event.target} 확인`
    : `${event.target} 후보 ${event.count}개 확인`;
}

export function PickingCard({ facts, progress }: { facts: string[]; progress: TurnProgress[] }) {
  return (
    <div className="relative flex flex-col gap-3.5 rounded-[26px] bg-white/60 px-[22px] py-5 lg:after:absolute lg:after:left-full lg:after:top-1/2 lg:after:-translate-y-1/2 lg:after:border-y-[13px] lg:after:border-l-[14px] lg:after:border-y-transparent lg:after:border-l-white/60 lg:after:content-['']">
      <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[20px] font-bold leading-[1.4] tracking-[-0.025em] text-foreground">
        고르고 있어요, 멍!
        <span aria-hidden className="flex gap-[5px]">
          <span className={DOT} />
          <span className={`${DOT} [animation-delay:150ms]`} />
          <span className={`${DOT} [animation-delay:300ms]`} />
        </span>
      </p>
      <ul aria-label="고를 때 보는 것" className="flex flex-wrap gap-2 text-[14px] font-semibold text-brand">
        {facts.map((fact) => <li key={fact} className="rounded-full bg-white/70 px-3 py-1.5">{fact}</li>)}
      </ul>
      <div role="status" aria-live="polite" className="flex flex-wrap gap-2 text-[14px] font-semibold text-brand empty:hidden">
        {progress.map((event) => (
          <span key={progressKey(event)} className="rounded-full px-3 py-1.5 ring-[1.5px] ring-inset ring-brand-soft">
            ✓ {progressLabel(event)}
          </span>
        ))}
      </div>
    </div>
  );
}
