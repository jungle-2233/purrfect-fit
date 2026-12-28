import type { CatalogProduct } from "../types";

const ASKS = ["산책할 때 입을 옷 찾아줘", "더 따뜻한 옷 찾아줘", "다리 안 끼우는 옷 찾아줘"];

/** 첫 화면 왼쪽: 강아지의 말과 바로 보낼 수 있는 부탁 */
export function StageIntro({ worn, notice, isBusy, onAsk }: {
  worn: CatalogProduct | null;
  notice: string | null;
  isBusy: boolean;
  onAsk: (text: string) => void;
}) {
  return (
    <div className="flex h-full flex-col justify-center gap-5">
      <h1 role="status" className="text-balance text-[28px] font-bold leading-[1.28] tracking-[-0.035em] text-foreground lg:text-[34px]">
        {worn ? "이 옷 어때요? 다른 옷도 입어 볼게요." : "필요한 걸 말해 주면 같이 골라 볼게요."}
      </h1>
      {notice && <p role="status" className="text-[14px] text-foreground-muted">{notice}</p>}
      <div role="group" aria-label="바로 부탁하기" className="flex flex-wrap gap-2 lg:flex-col lg:items-start">
        {ASKS.map((ask) => (
          <button
            key={ask}
            type="button"
            disabled={isBusy}
            onClick={() => onAsk(ask)}
            className="min-h-11 rounded-full bg-white/70 px-4 text-[14px] font-bold text-brand transition hover:bg-white disabled:opacity-60"
          >
            {ask}
          </button>
        ))}
      </div>
    </div>
  );
}
