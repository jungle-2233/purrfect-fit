import { EmptyFloor } from "@/components/dog-3d/EmptyFloor";
import { failureText } from "@/entities/pet/petModelText";

const CHIP = "shadow-pawfit-sm whitespace-nowrap rounded-[15px] bg-white/60 backdrop-blur-sm px-[13px] py-[5px] text-[12px] font-medium text-foreground-muted";

/** 3D를 만드는 동안 강아지 자리에 보여주는 빈 받침대와 안내 */
export function MakingStage({ message }: { message: string | null }) {
  return (
    <div className="relative size-full">
      <EmptyFloor />
      {message && (
        <p role="status" className={`${CHIP} absolute bottom-[12px] left-1/2 -translate-x-1/2`}>
          {message}
        </p>
      )}
    </div>
  );
}

interface MyDogNoticeProps {
  /** 비슷한 강아지를 보여주는 동안 내 강아지를 만들고 있으면 보여줄 말. 아니면 null */
  makingMessage: string | null;
  failure: { reason: string | null } | null;
  isSimilar: boolean;
  onRetry: () => void;
}

/** 강아지 위쪽의 짧은 안내. 알릴 것이 없으면 아무것도 그리지 않는다. */
export function MyDogNotice({ makingMessage, failure, isSimilar, onRetry }: MyDogNoticeProps) {
  if (!makingMessage && !failure && !isSimilar) return null;
  return (
    <div role="status" className={`${CHIP} absolute left-1/2 top-[4px] z-10 flex -translate-x-1/2 items-center gap-2`}>
      {makingMessage ?? (failure ? failureText(failure.reason) : "비슷한 모습으로 보여드려요")}
      {failure && !makingMessage && (
        <button type="button" onClick={onRetry} className="font-bold text-brand hover:underline">
          다시 시도
        </button>
      )}
    </div>
  );
}
