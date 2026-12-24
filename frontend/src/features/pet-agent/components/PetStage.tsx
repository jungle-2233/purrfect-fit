"use client";

import { DogFittingViewer } from "@/components/dog-3d/DogFittingViewer";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";

const DOG_LABEL = "콩이 미리보기";

const DOG_FILES = {
  bodyUrl: "/dogs/maltese-standing.body.spz",
  coatUrl: "/dogs/maltese-standing.coat.spz",
  tailUrl: "/dogs/maltese-standing.tail.spz",
  fitUrl: "/dogs/maltese-standing.fit.json",
};

/** 말풍선 아래 강아지 자리: 드래그로 돌려 보는 3D 강아지 */
export function PetStage() {
  // 털과 꼬리는 항상 움직이고, "애니메이션 줄이기"를 켠 사람에게만 멈춰서 보여준다.
  const moving = !usePrefersReducedMotion();

  return (
    <div className="relative h-[410px] lg:h-auto lg:min-h-[260px] lg:flex-1">
      <div className="absolute inset-x-0 bottom-0 top-[8px]">
        <DogFittingViewer
          {...DOG_FILES}
          label={DOG_LABEL}
          loadingMessage="콩이를 불러오는 중이에요"
          sway={moving}
          wag={moving}
          fallback={
            <img
              src="/figma-1223/kong-front.png"
              alt={DOG_LABEL}
              width={270}
              height={362}
              className="pointer-events-none absolute bottom-[28px] left-1/2 h-[calc(100%-48px)] max-h-[362px] w-[270px] -translate-x-1/2 object-contain"
            />
          }
        />
      </div>
    </div>
  );
}
