"use client";

import { useEffect, useState, type RefObject } from "react";
import { AnimatedDogViewer, type DogSize } from "@/components/dog-3d/AnimatedDogViewer";
import { FailedDog } from "@/components/dog-3d/FailedDog";
import type { useDogProfile } from "@/entities/pet/useDogProfile";
import { wearProduct } from "@/entities/product/wornProduct";
import { BreedTestPicker } from "../breed-test/BreedTestPicker";
import { useBreedTest } from "../breed-test/useBreedTest";
import { DressTestPicker } from "../dress-test/DressTestPicker";
import { useDressTest } from "../dress-test/useDressTest";
import type { useGroom } from "../groom/useGroom";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";
import { MakingStage } from "../my-dog/MakingStage";
import { PaperDog } from "../my-dog/PaperDog";
import { useMyDog } from "../my-dog/useMyDog";
import { useDebut } from "../play/useDebut";
import { useDogReactions } from "../play/useDogReactions";
import type { ServiceShow } from "../service-show/useServiceShow";
import { TryOnBar } from "../try-on/TryOnBar";
import type { useTryOn } from "../try-on/useTryOn";
import { Pill } from "./Pill";

// 이름은 화면 위쪽에 나오므로 등록한 강아지는 이름 없이 적는다.
const MY_DOG_TEXT = { label: "내 강아지 미리보기", loading: "강아지를 불러오는 중이에요" };
const DEMO_DOG_TEXT = { label: "콩이 미리보기", loading: "콩이를 불러오는 중이에요" };
const DOG_URL = "/dogs/curly-white/";
const SHOW_TEST_PICKERS = process.env.NODE_ENV !== "production";

/** 만드는 중이거나 만들지 못했으면 3D가 없어 옷을 입힐 수 없다. */
export type DogState = "making" | "failed" | "shown";

interface PetStageProps {
  /** 몸 모양을 보여주는 데만 쓴다. 옷 사이즈 판정에는 쓰지 않는다. */
  size: DogSize;
  /** 강아지가 있는 칸. 옷을 입힐 때 화면 안으로 스크롤하는 데 쓴다. */
  stageRef: RefObject<HTMLDivElement | null>;
  /** 미용 버튼을 강아지 위쪽에 놓을지. 기본은 아래쪽 */
  actionsOnTop?: boolean;
  /** 개발용 강아지·옷 고르는 칸을 보여 줄지. 배포된 사이트에서는 늘 숨긴다. */
  showTestPickers?: boolean;
  profile: ReturnType<typeof useDogProfile>;
  tryOn: ReturnType<typeof useTryOn>;
  /** 사이즈·색상 칸을 다른 곳에 따로 그리면 false */
  showTryOnBar?: boolean;
  /** 사진으로 3D를 만들기 시작하거나, 다 만들었거나, 만들지 못했을 때 */
  onDogStateChange?: (state: DogState) => void;
  /** 미용해 볼 수 있는 화면이면 넘긴다. */
  groom?: ReturnType<typeof useGroom>;
  /** 첫 화면에서 서비스를 차례로 보여 주는 중이면 넘긴다. 고른 옷이 있으면 그 옷을 입는다 */
  serviceShow?: ServiceShow;
  /** 미용 칸을 여닫는 버튼을 보여 줄지 */
  showGroomButton?: boolean;
  /** 휴대폰에서 부모 칸 크기에 맞춰 강아지만 작게 보여 줄지. 안내와 버튼은 숨긴다. */
  isCompact?: boolean;
}

/** 드래그로 돌려 보는 움직이는 3D 강아지와 미용 버튼. 3D를 만들지 못했으면 올린 사진을 보여준다. */
export function PetStage({
  size, stageRef, profile, tryOn, showTryOnBar = true, actionsOnTop = false, showTestPickers = SHOW_TEST_PICKERS, onDogStateChange,
  groom, serviceShow, showGroomButton = false, isCompact = false,
}: PetStageProps) {
  // 숨쉬기와 꼬리 흔들기는 계속 하고, "애니메이션 줄이기"를 켠 사람에게만 멈춰서 보여준다.
  const still = usePrefersReducedMotion();
  const [ready, setReady] = useState(false);
  const [strands, setStrands] = useState(0);
  const myDog = useMyDog(DOG_URL);
  const breedTest = useBreedTest(myDog.baseUrl, size);
  const dressTest = useDressTest(breedTest.measured);
  const picked = tryOn.outfit ?? dressTest.outfit;
  // 테스트용 강아지를 고르면 내 강아지 대신 그 강아지를 보여준다.
  const isMine = !breedTest.isBreedAverage;
  const failure = isMine ? myDog.failure : null;
  // 만드는 동안에는 오려 낸 사진을, 오려 내지 못했으면(null) 올린 사진을 보여준다.
  const isMakingMine = isMine && myDog.isMakingCustom;
  const isWaiting = isMine && (myDog.isLoading || isMakingMine);
  // 3D를 다 불러올 때까지 남겨 두어, 빈 받침이 잠깐 보이지 않게 한다.
  const { isDebut, turnRef } = useDebut({ isMaking: isMakingMine, ready, sticker: myDog.sticker, still });
  const paper = isMine && !failure && (isMakingMine || !ready || isDebut) ? myDog.sticker : null;
  const isRegistered = profile.status !== "ready" || profile.dog !== null;
  const text = isMine && isRegistered ? MY_DOG_TEXT : DEMO_DOG_TEXT;
  const dogState: DogState = isMakingMine ? "making" : failure ? "failed" : "shown";

  useEffect(() => {
    onDogStateChange?.(dogState);
  }, [dogState, onDogStateChange]);

  useDogReactions(tryOn, still);

  return (
    <>
      <div ref={stageRef} className={`flex scroll-mt-[90px] flex-col lg:order-1 lg:flex-1 ${isCompact ? "max-lg:h-full max-lg:[&_[role=status]]:hidden" : ""}`}>
        <div className={`relative ${isCompact ? "h-full" : "h-[320px]"} lg:h-auto lg:min-h-[260px] lg:flex-1`}>
          <div className="absolute inset-x-0 bottom-0 top-[8px]">
            {failure ? (
              <FailedDog sticker={myDog.sticker} photo={myDog.photo} failure={failure} onRetry={myDog.retry} />
            ) : isWaiting ? (
              <MakingStage message={!paper && isMakingMine ? myDog.makingMessage : null} photo={isMakingMine && myDog.sticker === null ? myDog.photo : null} />
            ) : (
              <AnimatedDogViewer
                baseUrl={breedTest.baseUrl}
                label={text.label}
                size={breedTest.size}
                look={isMine ? myDog.look : null}
                outfit={picked ?? serviceShow?.outfit ?? null}
                onOutfitReady={(worn) => {
                  tryOn.onOutfitReady(picked && worn);
                  serviceShow?.onDone(picked ? null : worn);
                }}
                onOutfitError={tryOn.outfit ? tryOn.onWearError : picked || !serviceShow ? dressTest.onWearError : () => serviceShow.onDone(serviceShow.outfit)}
                cut={groom?.cut}
                loadingMessage={text.loading}
                still={still}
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
                message={tryOn.productId ? "다 만들면 고른 옷을 입혀 볼게요" : myDog.makingMessage}
              />
            )}
            {ready && !isWaiting && (
              <div className={`absolute left-1/2 z-10 flex -translate-x-1/2 gap-1.5 ${isCompact ? "max-lg:hidden" : ""} ${
                actionsOnTop ? "top-[4px] lg:top-[10%]" : "bottom-[8px]"
              }`}>
                {groom && showGroomButton && <Pill label="미용해 보기" isOn={groom.isOpen} onPress={groom.toggle} />}
              </div>
            )}
          </div>
        </div>
        {/* 강아지 발을 가리지 않게 아래에 놓는다. 입고 벗을 때 강아지 칸의 높이가 바뀌면 강아지가 움직이므로 자리를 늘 비워 둔다.
            110px은 옷 이름, 알약, 안내 한 줄까지의 높이다. 안내가 두 줄이 되면 넓은 화면에서는 아래 여백(-mb-5)으로 내려간다. */}
        {showTryOnBar && (
          <div className={`relative z-10 mt-2 flex min-h-[110px] items-start justify-center ${isCompact ? "max-lg:hidden" : ""}`}>
            {ready && !isWaiting && <div className="flex min-w-0 max-w-full justify-center lg:-mb-5"><TryOnBar tryOn={tryOn} /></div>}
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
