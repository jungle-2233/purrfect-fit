const ASKS = ["산책할 때 입을 옷 찾아줘", "더 따뜻한 옷 찾아줘", "다리 안 끼우는 옷 찾아줘"];

/** 강아지의 말 아래에 놓는, 누르면 바로 보내는 부탁 */
export function AskHints({ isBusy, onAsk }: { isBusy: boolean; onAsk: (text: string) => void }) {
  return (
    <div role="group" aria-label="바로 부탁하기" className="flex flex-wrap gap-2 lg:flex-col lg:items-start">
      {ASKS.map((ask) => (
        <button
          key={ask}
          type="button"
          disabled={isBusy}
          onClick={() => onAsk(ask)}
          className="min-h-11 rounded-full bg-white/60 px-4 text-[14px] font-bold text-brand transition hover:bg-white/90 disabled:opacity-60"
        >
          {ask}
        </button>
      ))}
    </div>
  );
}
