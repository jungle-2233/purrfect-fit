import { AssetImage } from "@/components/AssetImage";
import { CUTS } from "@/components/dog-3d/groom/cuts";
import type { CutId, useGroom } from "./useGroom";

const CARDS: { id: CutId | null; name: string }[] = [
  { id: null, name: "원래 모습" },
  ...(Object.keys(CUTS) as CutId[]).map((id) => ({ id, name: CUTS[id].name })),
];

/** 컷 그림을 누르면 무대의 강아지가 바로 그 모습으로 바뀐다. 넓은 화면은 강아지 오른쪽에서 위아래로, 좁은 화면은 강아지 아래에서 옆으로 넘긴다. */
export function GroomPanel({ groom, className }: { groom: ReturnType<typeof useGroom>; className: string }) {
  return (
    <section aria-label="미용해 보기" className={`flex min-h-0 min-w-0 flex-col gap-2 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[18px] font-bold leading-[1.35] tracking-[-0.02em] text-foreground lg:text-[20px]">어떤 컷이 어울릴까요?</h2>
        <button type="button" onClick={groom.close} className="min-h-11 shrink-0 px-1 text-[14px] font-bold text-brand hover:underline">닫기</button>
      </div>
      <p role="status" className="break-keep text-[14px] leading-[1.5] text-foreground-muted empty:hidden">
        {groom.isTooShort && "털이 짧은 아이라서 컷 모양이 다 나오지는 않아요."}
      </p>
      <ul className="flex snap-x scroll-px-1 gap-2 overflow-x-auto p-1 [scrollbar-width:none] lg:grid lg:min-h-0 lg:grid-cols-3 lg:content-start lg:gap-x-2 lg:gap-y-3 lg:overflow-y-auto lg:pb-6 lg:mask-b-from-[calc(100%-28px)]">
        {CARDS.map(({ id, name }) => {
          const isOn = groom.cutId === id;
          return (
            <li key={name} className="w-[84px] shrink-0 snap-start lg:w-auto">
              <button type="button" aria-pressed={isOn} onClick={() => groom.pick(id)} className="group block w-full text-center">
                <AssetImage src={`/groom/${id ?? "original"}.webp`} alt="" width={240} height={240} loading="eager"
                  className={`aspect-square w-full rounded-[18px] object-cover transition ${isOn ? "ring-2 ring-brand" : "group-hover:brightness-[1.03]"}`} />
                <span className={`mt-1.5 block break-keep text-[12px] leading-[16px] ${isOn ? "font-bold text-brand" : "font-medium text-foreground"}`}>{name}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
