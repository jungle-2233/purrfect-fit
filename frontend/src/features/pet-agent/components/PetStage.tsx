"use client";

import { useState } from "react";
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
  const [ready, setReady] = useState(false);
  // 털과 꼬리는 항상 움직이고, "애니메이션 줄이기"를 켠 사람에게만 멈춰서 보여준다.
  const moving = !usePrefersReducedMotion();

  return (
    <div className="relative h-[438px] pt-2">
      <DogFittingViewer
        {...DOG_FILES}
        label={DOG_LABEL}
        loadingMessage="콩이를 불러오는 중이에요"
        sway={moving}
        wag={moving}
        onReadyChange={setReady}
        fallback={
          <img
            src="/figma-1223/kong-front.png"
            alt={DOG_LABEL}
            width={292}
            height={392}
            className="pointer-events-none absolute bottom-[28px] left-1/2 h-[386px] w-[288px] -translate-x-1/2 object-contain"
          />
        }
      />

      {ready && (
        <div className="shadow-pawfit-sm pointer-events-none absolute bottom-[12px] left-1/2 flex -translate-x-1/2 items-center gap-[6px] whitespace-nowrap rounded-[15px] bg-white px-[13px] py-[5px]">
          <span className="text-[13px] font-bold text-brand">360°</span>
          <span className="text-[12px] font-medium text-foreground-muted">드래그해서 돌려 보기</span>
        </div>
      )}
    </div>
  );
}
