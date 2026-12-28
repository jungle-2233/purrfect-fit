import Link from "next/link";

const ASKS = ["산책할 때 입을 옷 찾아줘", "더 따뜻한 옷 찾아줘", "다리 안 끼우는 옷 찾아줘"];
const HINT =
  "flex min-h-11 items-center px-3 text-[14px] font-medium text-brand underline decoration-brand/35 underline-offset-[5px] hover:decoration-brand disabled:opacity-60 sm:px-4 sm:text-[15px]";

/** 입력칸 아래에 놓는, 누르면 바로 보내는 부탁 */
export function AskHints({ isBusy, onAsk }: { isBusy: boolean; onAsk: (text: string) => void }) {
  return (
    <div role="group" aria-label="바로 부탁하기" className="flex flex-wrap justify-center">
      {ASKS.map((ask) => (
        <button key={ask} type="button" disabled={isBusy} onClick={() => onAsk(ask)} className={HINT}>{ask}</button>
      ))}
      <Link href="/products" className={HINT}>전체 상품 보기</Link>
    </div>
  );
}
