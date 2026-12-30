"use client";

import { useEffect, useState, type RefObject } from "react";
import {
  AnimatedDogViewer,
  type DogAction,
  type DogSize,
} from "@/components/dog-3d/AnimatedDogViewer";
import type { useDogProfile } from "@/entities/pet/useDogProfile";
import { wearProduct } from "@/entities/product/wornProduct";
import { BreedTestPicker } from "../breed-test/BreedTestPicker";
import { useBreedTest } from "../breed-test/useBreedTest";
import { DressTestPicker } from "../dress-test/DressTestPicker";
import { useDressTest } from "../dress-test/useDressTest";
import type { useGroom } from "../groom/useGroom";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";
import { CoatPicker } from "../my-dog/CoatPicker";
import { MakingStage, MyDogNotice } from "../my-dog/MyDogNotice";
import { PaperDog } from "../my-dog/PaperDog";
import { useMyDog } from "../my-dog/useMyDog";
import { useDebut } from "../play/useDebut";
import { useDogReactions } from "../play/useDogReactions";
import { TryOnBar } from "../try-on/TryOnBar";
import type { useTryOn } from "../try-on/useTryOn";

// 이름은 화면 위쪽에 나오므로 등록한 강아지는 이름 없이 적는다.
const MY_DOG_TEXT = { label: "내 강아지 미리보기", loading: "강아지를 불러오는 중이에요" };
const DEMO_DOG_TEXT = { label: "콩이 미리보기", loading: "콩이를 불러오는 중이에요" };
const DOG_URL = "/dogs/curly-white/";
const SHOW_TEST_PICKERS = process.env.NODE_ENV !== "production";

const ACTIONS: { action: DogAction; label: string }[] = [
  { action: "lick", label: "바닥 핥기" },
  { action: "walk", label: "걷기" },
];

interface PetStageProps {
  /** 몸 모양을 보여주는 데만 쓴다. 옷 사이즈 판정에는 쓰지 않는다. */
  size: DogSize;
  /** 강아지가 있는 칸. 옷을 입힐 때 화면 안으로 스크롤하는 데 쓴다. */
  stageRef: RefObject<HTMLDivElement | null>;
  /** 동작 버튼을 강아지 위쪽에 놓을지. 기본은 아래쪽 */
  actionsOnTop?: boolean;
  /** 개발용 강아지·옷 고르는 칸을 보여 줄지. 배포된 사이트에서는 늘 숨긴다. */
  showTestPickers?: boolean;
  profile: ReturnType<typeof useDogProfile>;
  tryOn: ReturnType<typeof useTryOn>;
  /** 사이즈·색상 칸을 다른 곳에 따로 그리면 false */
  showTryOnBar?: boolean;
  /** 사진으로 3D를 만들기를 기다리기 시작하거나 끝났을 때 */
  onMakingChange?: (isMaking: boolean) => void;
  /** 강아지 동작을 이 칸 밖에서도 시키려면 넘긴다. 없으면 이 칸의 동작 버튼만 쓴다. */
  actionState?: [DogAction | null, (action: DogAction | null) => void];
  /** 들판에서 뛰어다니기를 눌렀을 때. 없으면 버튼이 나오지 않는다. */
  onRoam?: () => void;
  /** 강아지가 들판에 나가 있는지. 이 칸은 비워 두고, 강아지는 들판의 같은 자리에 보인다. */
  isOut?: boolean;
  /** 옷 사이즈를 고르는 칸 뒤에 비치지 않는 바탕을 깔지. 들판 위에서도 글이 읽힌다 */
  isBarOpaque?: boolean;
  /** 미용해 볼 수 있는 화면이면 넘긴다. */
  groom?: ReturnType<typeof useGroom>;
  /** 미용 칸을 여닫는 버튼을 보여 줄지 */
  showGroomButton?: boolean;
}

/** 강아지 위의 작은 버튼 */
function Pill({ label, isOn, onPress }: { label: string; isOn: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={isOn}
      onClick={onPress}
      className={`shadow-pawfit-sm h-[30px] whitespace-nowrap rounded-full px-[13px] text-[12px] font-bold transition ${
        isOn ? "bg-brand text-white" : "bg-white/60 text-foreground-muted backdrop-blur-sm hover:text-brand"
      }`}
    >
      {label}
    </button>
  );
}

/** 드래그로 돌려 보는 움직이는 3D 강아지와 동작 버튼. */
export function PetStage({
  size, stageRef, profile, tryOn, showTryOnBar = true, actionsOnTop = false, showTestPickers = SHOW_TEST_PICKERS, onMakingChange, actionState, onRoam, isOut = false, isBarOpaque = false,
  groom, showGroomButton = false,
}: PetStageProps) {
  // 숨쉬기와 꼬리 흔들기는 계속 하고, "애니메이션 줄이기"를 켠 사람에게만 멈춰서 보여준다.
  const still = usePrefersReducedMotion();
  const [ready, setReady] = useState(false);
  const ownAction = useState<DogAction | null>(null);
  const [action, setAction] = actionState ?? ownAction;
  const [strands, setStrands] = useState(0);
  const myDog = useMyDog(DOG_URL);
  const breedTest = useBreedTest(myDog.baseUrl, size);
  const dressTest = useDressTest(breedTest.measured);
  // 테스트용 강아지를 고르면 내 강아지 대신 그 강아지를 보여준다.
  const isMine = !breedTest.isBreedAverage;
  // 만드는 동안에는 오려 낸 사진을 보여준다. 사진을 오려 내지 못했으면(null) 비슷한 강아지를 보여준다.
  const isMakingMine = isMine && myDog.isMakingCustom && myDog.sticker !== null;
  const isWaiting = isMine && (myDog.isLoading || myDog.isMaking || isMakingMine);
  // 3D를 다 불러올 때까지 남겨 두어, 빈 받침이 잠깐 보이지 않게 한다.
  const { isDebut, turnRef } = useDebut({ isMaking: isMakingMine, ready, sticker: myDog.sticker, still });
  const paper = isMine && (isMakingMine || !ready || isDebut) ? myDog.sticker : null;
  const isRegistered = profile.status !== "ready" || profile.dog !== null;
  const text = isMine && isRegistered ? MY_DOG_TEXT : DEMO_DOG_TEXT;
  const coat = isMine && !isWaiting ? myDog.coat : null;

  useEffect(() => {
    onMakingChange?.(isMakingMine);
  }, [isMakingMine, onMakingChange]);

  useDogReactions(tryOn, still);

  return (
    <>
      <div ref={stageRef} className="flex scroll-mt-[90px] flex-col lg:order-1 lg:flex-1">
        <div className="relative h-[320px] lg:h-auto lg:min-h-[260px] lg:flex-1">
          <div className={`absolute inset-x-0 bottom-0 top-[8px] transition-[opacity,visibility] duration-500 ${isOut ? "invisible opacity-0" : onRoam ? "delay-200" : ""}`}>
            {isMine && !isWaiting && (
              <MyDogNotice failure={myDog.failure} isSimilar={myDog.isSimilar} onRetry={() => void myDog.retry()} />
            )}
            {isWaiting ? (
              <MakingStage message={!paper && (myDog.isMaking || isMakingMine) ? "내 강아지를 만드는 중이에요" : null} />
            ) : (
              <AnimatedDogViewer
                baseUrl={breedTest.baseUrl}
                label={text.label}
                size={breedTest.size}
                look={isMine ? myDog.look : null}
                outfit={tryOn.outfit ?? dressTest.outfit}
                onOutfitReady={tryOn.onOutfitReady}
                onOutfitError={tryOn.outfit ? tryOn.onWearError : dressTest.onWearError}
                cut={groom?.cut}
                onGroomed={groom?.onGroomed}
                loadingMessage={text.loading}
                still={still}
                action={action}
                onActionChange={setAction}
                onReadyChange={setReady}
                onStrandsChange={setStrands}
                onUsualSize={breedTest.onUsualSize}
                fallback={
                  <img
                    src="/figma-1223/kong-front.png"
                    alt={text.label}
                    width={270}
                    height={362}
                    className="pointer-events-none absolute bottom-[28px] left-1/2 h-[calc(100%-48px)] max-h-[362px] w-[270px] -translate-x-1/2 object-contain"
                  />
                }
              />
            )}
            {paper && (
              <PaperDog
                picture={paper}
                still={still}
                turnRef={turnRef}
                message={tryOn.productId ? "다 만들면 고른 옷을 입혀 볼게요" : "내 강아지를 만드는 중이에요"}
              />
            )}
            {ready && !isWaiting && (
              <div className={`absolute left-1/2 z-10 flex -translate-x-1/2 gap-1.5 ${
                // 위쪽에는 MyDogNotice가 먼저 있어 그 아래에 놓는다
                !actionsOnTop ? "bottom-[8px]" : isMine && (myDog.failure || myDog.isSimilar) ? "top-[44px]" : "top-[4px] lg:top-[10%]"
              }`}>
                {!still && ACTIONS.map(({ action: name, label }) => (
                  <Pill key={name} label={label} isOn={action === name} onPress={() => setAction(action === name ? null : name)} />
                ))}
                {!still && onRoam && <Pill label="뛰어다니기" isOn={false} onPress={onRoam} />}
                {groom && showGroomButton && <Pill label="미용해 보기" isOn={groom.isOpen} onPress={groom.toggle} />}
                {coat && <CoatPicker coat={coat} onPick={(length) => void myDog.changeCoat(length)} />}
              </div>
            )}
          </div>
        </div>
        {/* 강아지 발을 가리지 않게 아래에 놓는다. 입고 벗을 때 강아지 칸의 높이가 바뀌면 강아지가 움직이므로 자리를 늘 비워 둔다.
            110px은 옷 이름, 알약, 안내 한 줄까지의 높이다. 안내가 두 줄이 되면 넓은 화면에서는 아래 여백(-mb-5)으로 내려간다. */}
        {showTryOnBar && (
          <div className={`relative z-10 mt-2 flex items-start justify-center ${isOut ? "pointer-events-auto min-h-0 lg:min-h-[110px]" : "min-h-[110px]"}`}>
            {ready && !isWaiting && <div className={`flex min-w-0 max-w-full justify-center lg:-mb-5 ${isBarOpaque ? "rounded-[28px] bg-(--tint) px-5 py-3 empty:hidden" : ""}`}><TryOnBar tryOn={tryOn} /></div>}
          </div>
        )}
      </div>
      {/* 개발용. 배포된 사이트에서는 숨긴다. 넓은 화면에서는 강아지 왼쪽 빈 공간에, 좁은 화면에서는 대화 아래에 놓는다. */}
      {SHOW_TEST_PICKERS && showTestPickers && (
        <div className="order-last mt-3 space-y-3 xl:absolute xl:inset-y-0 xl:right-full xl:mr-4 xl:mt-0 xl:w-[88px] xl:overflow-y-auto min-[100rem]:w-[176px] min-[116.25rem]:w-[320px]">
          <DressTestPicker
            clothes={dressTest.clothes}
            worn={dressTest.outfit?.item ?? null}
            sizeLabel={dressTest.sizeLabel}
            fit={dressTest.fit}
            isBreedAverage={breedTest.isBreedAverage}
            error={dressTest.error}
            onToggle={(item) => {
              wearProduct(null);
              dressTest.toggle(item);
            }}
            onPickSize={dressTest.pickSize}
          />
          <BreedTestPicker
            breedId={breedTest.breedId}
            strands={strands}
            onPick={breedTest.setBreedId}
          />
        </div>
      )}
    </>
  );
}
