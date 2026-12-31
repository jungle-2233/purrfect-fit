import { MyDogStage } from "@/components/dog-3d/MyDogStage";
import { PawCheckbox } from "@/components/PawCheckbox";
import type { DogProfile } from "@/entities/pet/types";
import { toDateString } from "@/lib/date";
import { withParticle } from "@/lib/particle";
import { useJoin } from "../hooks/useJoin";
import { toPenpalDog } from "../text";
import type { PenpalState } from "../types";
import { PenpalLayout } from "./PenpalLayout";
import { ProfilePreview } from "./ProfilePreview";

/** 개개팅을 켜기 전 화면: 나이 확인과 사진을 받고, 상대에게 보일 모습을 먼저 보여 준다. */
export function JoinScreen({ dog, onJoined }: { dog: DogProfile; onJoined: (penpal: PenpalState) => void }) {
  const form = useJoin(dog, onJoined);
  return (
    <PenpalLayout
      title={`${withParticle(dog.name, "과", "와")} 닮은 친구를 만나요.`}
      intro={<p className="text-[16px] leading-[1.5] text-foreground-muted">보호자끼리 편지를 주고받는 펜팔이에요.</p>}
      stage={<MyDogStage dog={dog} />}
      side={
        <>
          <h2 className="text-[14px] font-bold lg:text-[22px] lg:leading-[1.3] lg:tracking-[-0.03em]">상대에게는 이렇게 보여요</h2>
          <ProfilePreview
            dog={{ ...toPenpalDog(dog, toDateString(new Date())), imageUrl: form.photoUrl }}
            isLoading={form.isPhotoLoading}
            isLocked={form.isSaving}
            error={form.photoError}
            tip={form.photoTip}
            onPick={form.pickPhoto}
          />
          <p className="text-[13px] leading-[1.6] text-foreground-muted">
            내 이름, 이메일, 구매 내역은 보이지 않아요.
            {form.hasNewPhoto && ` 시작하면 이 사진이 ${dog.name} 프로필에도 저장돼요.`}
          </p>
        </>
      }
      isActionLeft
      action={
        <div className="flex flex-col gap-3 lg:items-start">
          <PawCheckbox checked={form.isAdult} onChange={form.setIsAdult} disabled={form.isSaving} label="만 19세 이상이에요"
            labelClassName="min-h-11 text-[15px] font-semibold text-foreground" />
          <p role="alert" className="text-[13px] font-bold leading-[1.5] text-danger empty:hidden">{form.message}</p>
          <button
            type="button"
            disabled={form.isSaving || form.isPhotoLoading}
            onClick={() => void form.join()}
            className="min-h-12 rounded-full bg-brand px-6 text-[15px] font-bold text-white transition hover:bg-brand-hover disabled:opacity-60"
          >
            {form.isSaving ? "시작하는 중" : "개개팅 시작하기"}
          </button>
          <p className="text-[13px] text-foreground-muted max-lg:text-center">언제든 참여를 끌 수 있어요.</p>
        </div>
      }
    />
  );
}
