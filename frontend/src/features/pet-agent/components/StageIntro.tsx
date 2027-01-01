import Link from "next/link";
import { PawIcon } from "@/components/icons";
import { AskHints } from "./AskHints";
import { WeightFollowUp } from "./WeightFollowUp";
import { CartStockNotice } from "./CartStockNotice";
import type { DogState } from "./PetStage";
import type { SoldOutCartOption } from "../cartStock";

const BEFORE = "필요한 걸 말해 주면 같이 골라 볼게요.";
const WEARING = "이 옷 어때요? 다른 옷도 입어 볼게요.";

const placeLink = "inline-flex min-h-11 items-center gap-2 rounded-full bg-brand px-4 text-sm font-bold text-white transition hover:bg-brand-hover";

const DRESS_TEXT: Record<DogState, string> = {
  making: "3D가 완성되면 옷을 입어 볼게요.",
  failed: "지금은 옷을 입어 볼 수 없지만, 아래에서 옷을 누르면 사이즈를 볼 수 있어요.",
  shown: "아래에서 옷을 누르면 바로 입어 볼게요.",
};

interface StageIntroProps {
  petId?: string | null;
  onAskWeight: () => void;
  onExplore?: (original: SoldOutCartOption) => void;
  isWearing: boolean;
  /** 옷을 입힐 3D 강아지가 있는지 */
  dogState: DogState;
  notice: string | null;
  isBusy: boolean;
  onAsk: (text: string) => void;
}

/** 첫 화면 왼쪽: 강아지의 말과 바로 보낼 수 있는 부탁. 옷을 입고 벗어도 높이가 같다. 휴대폰에서는 바로 아래에 강아지가 있어, 높이가 바뀌면 강아지가 움직인다. */
export function StageIntro({ petId, onAskWeight, isWearing, dogState, notice, isBusy, onAsk, onExplore }: StageIntroProps) {
  const greeting = (
    <>
      <h1 role="status" className="grid text-balance text-[28px] font-bold leading-[1.28] tracking-[-0.035em] text-foreground lg:text-[34px]">
        <span className="[grid-area:1/1]">{isWearing ? WEARING : BEFORE}</span>
        {/* 지금 안 하는 말도 같은 자리에 안 보이게 두어, 둘 가운데 긴 쪽의 높이를 늘 차지한다. */}
        <span aria-hidden className="invisible [grid-area:1/1]">{isWearing ? BEFORE : WEARING}</span>
      </h1>
      <p className={`text-[16px] leading-[1.5] text-foreground-muted ${isWearing ? "invisible" : ""}`}>{DRESS_TEXT[dogState]}</p>
    </>
  );
  return (
    <div className="flex h-full flex-col justify-center gap-4">
      <CartStockNotice onExplore={isBusy ? undefined : onExplore} stockIntro={greeting}
        fallback={isBusy ? greeting : (
          <WeightFollowUp key={petId} petId={petId} onAskWeight={onAskWeight}>
            {greeting}
          </WeightFollowUp>
        )} />
      {notice && <p role="status" className="text-[14px] text-foreground-muted">{notice}</p>}
      <AskHints isBusy={isBusy} onAsk={onAsk} />
      <div className="flex flex-wrap gap-2">
        <Link href="/nearby" className={placeLink}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
            <circle cx="12" cy="10" r="2.75" />
          </svg>
          내 주변
        </Link>
        <Link href="/walk" className={placeLink}>
          <PawIcon className="w-[18px]" />
          산책 모임
        </Link>
      </div>
    </div>
  );
}
