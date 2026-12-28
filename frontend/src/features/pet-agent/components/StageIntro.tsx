import { AskHints } from "./AskHints";

interface StageIntroProps {
  isWearing: boolean;
  notice: string | null;
  isBusy: boolean;
  onAsk: (text: string) => void;
}

/** 첫 화면 왼쪽: 강아지의 말과 바로 보낼 수 있는 부탁 */
export function StageIntro({ isWearing, notice, isBusy, onAsk }: StageIntroProps) {
  return (
    <div className="flex h-full flex-col justify-center gap-4">
      <h1 role="status" className="text-balance text-[28px] font-bold leading-[1.28] tracking-[-0.035em] text-foreground lg:text-[34px]">
        {isWearing ? "이 옷 어때요? 다른 옷도 입어 볼게요." : "필요한 걸 말해 주면 같이 골라 볼게요."}
      </h1>
      {!isWearing && <p className="text-[16px] leading-[1.5] text-foreground-muted">아래에서 옷을 누르면 바로 입어 볼게요.</p>}
      {notice && <p role="status" className="text-[14px] text-foreground-muted">{notice}</p>}
      <AskHints isBusy={isBusy} onAsk={onAsk} />
    </div>
  );
}
