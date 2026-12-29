import { useState } from "react";
import { ALLERGY_PROMPT } from "../recommendationPanel";
import { AllergyDialog } from "./AllergyDialog";

interface AllergyNoticeProps {
  petName: string;
  /** 상품을 고른 뒤에 알레르기를 등록했다. 보이는 상품은 등록하기 전에 고른 것이다. */
  isRegistered: boolean;
  isBusy: boolean;
  onAskAgain: () => void;
}

/** 알레르기를 몰라 확인하지 못한 상품들 위에 한 번만 보여 주는 안내 */
export function AllergyNotice({ petName, isRegistered, isBusy, onAskAgain }: AllergyNoticeProps) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className={`flex flex-col gap-3 rounded-[22px] p-4 break-keep ${isRegistered ? "bg-safe-soft" : "bg-warn-soft"}`}>
      <div role="status" className="space-y-1">
        <p className="text-[15px] leading-[1.4] font-bold">{isRegistered ? "알레르기 정보를 등록했어요." : ALLERGY_PROMPT}</p>
        <p className="text-[13px] leading-[1.5] text-foreground-muted">
          {isRegistered ? "아래 상품은 등록하기 전에 고른 거예요. 새 정보로 다시 골라 드릴게요." : "등록하면 피해야 할 원료가 있는지 확인해 드려요."}
        </p>
      </div>
      {/* 창을 닫으면 초점이 돌아오도록 두 상태가 같은 버튼을 쓴다. */}
      <button type="button" disabled={isRegistered && isBusy} aria-haspopup={isRegistered ? undefined : "dialog"}
        onClick={isRegistered ? onAskAgain : () => setIsOpen(true)}
        className={`min-h-11 w-full rounded-full px-4 text-[14px] font-bold text-white transition disabled:opacity-60 ${isRegistered ? "bg-safe hover:opacity-90" : "bg-brand hover:bg-brand-hover"}`}>
        {isRegistered ? "다시 추천받기" : "알레르기 정보 등록하기"}
      </button>
      {isOpen && <AllergyDialog petName={petName} onClose={() => setIsOpen(false)} />}
    </div>
  );
}
