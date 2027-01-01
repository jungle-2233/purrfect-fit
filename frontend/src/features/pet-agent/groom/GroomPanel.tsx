import { useCuts } from "./useCuts";
import type { useGroom } from "./useGroom";

/**
 * 우리 강아지에게 맞는 컷만, 우리 강아지가 그 컷을 한 그림으로 보여 준다. 누르면 무대의 강아지가 바로 그 모습으로 바뀐다.
 * 넓은 화면은 강아지 오른쪽에서 위아래로, 좁은 화면은 강아지 아래에서 옆으로 넘긴다.
 */
export function GroomPanel({ groom, className }: { groom: ReturnType<typeof useGroom>; className: string }) {
  const { cards, note, later } = useCuts(groom.breed);
  return (
    <section aria-label="미용해 보기" className={`flex min-h-0 min-w-0 flex-col gap-2 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[18px] font-bold leading-[1.35] tracking-[-0.02em] text-foreground lg:text-[20px]">어떤 미용이 어울릴까요?</h2>
        <button type="button" onClick={groom.close} className="min-h-11 shrink-0 px-1 text-[14px] font-bold text-brand hover:underline">닫기</button>
      </div>
      <p role="status" className="break-keep text-[14px] leading-[1.5] text-foreground-muted">
        {note}
        {later.length > 0 && ` ${later.join(", ")}은 털이 더 자라면 할 수 있어요.`}
      </p>
      <ul className="flex snap-x scroll-px-1 gap-2.5 overflow-x-auto p-1 [scrollbar-width:none] empty:hidden lg:grid lg:min-h-0 lg:grid-cols-2 lg:content-start lg:gap-x-3 lg:gap-y-4 lg:overflow-y-auto lg:pb-6 lg:mask-b-from-[calc(100%-28px)]">
        {cards.map(({ id, name, about, picture }) => {
          const isOn = groom.cutId === id;
          return (
            <li key={name} className="w-[124px] shrink-0 snap-start lg:w-auto">
              <button type="button" aria-pressed={isOn} onClick={() => groom.pick(id)} className="group block w-full text-left">
                <span className={`block aspect-square overflow-hidden rounded-[20px] bg-brand/10 transition ${isOn ? "ring-2 ring-brand" : "group-hover:bg-brand/15"}`}>
                  {picture ? <img src={picture} alt="" width={288} height={288} className="size-full object-contain" />
                    : <span aria-hidden className="block size-full animate-pulse bg-white/40 motion-reduce:animate-none" />}
                </span>
                <span className={`mt-2 block break-keep text-[14px] leading-[1.35] ${isOn ? "font-bold text-brand" : "font-bold text-foreground"}`}>{name}</span>
                <span className="mt-0.5 block break-keep text-[12px] leading-[1.4] text-foreground-muted">{about}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
