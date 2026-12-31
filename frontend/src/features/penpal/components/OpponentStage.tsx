import { useState } from "react";
import { AnimatedDogViewer } from "@/components/dog-3d/AnimatedDogViewer";
import { useOpponent3d } from "../hooks/useOpponent3d";
import type { PenpalDog } from "../types";
import { PhotoStage } from "./PhotoStage";

/** 치수는 서버가 보내지 않아 기본 체형으로 보여 준다. */
const NO_SIZE = { neckCm: null, chestCm: null, backCm: null, weightKg: null };

/** 내 강아지와 마주 보는 상대 강아지. 3D를 받기 전이거나 3D가 없으면 사진을 보여 준다. className에는 높이를 적는다. */
export function OpponentStage({ dog, className }: { dog: PenpalDog; className: string }) {
  const url = useOpponent3d(dog.customModelId);
  const [still] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  if (url === null) return <PhotoStage dog={dog} className={className} />;
  return (
    // 3D는 모두 왼쪽을 봐서 그림만 좌우로 뒤집는다. 뒤집으면 손으로 돌리는 방향이 반대가 되어 누를 수 없게 한다.
    <div className={`pointer-events-none w-full [&_[role=img]:has(canvas)]:-scale-x-100 [&_canvas]:size-full [&_canvas]:max-w-full ${className}`}>
      <AnimatedDogViewer
        baseUrl={url}
        label={`${dog.name}의 3D 모습`}
        size={NO_SIZE}
        loadingMessage={`${dog.name} 불러오는 중`}
        still={still}
        fallback={<div className="absolute inset-0 flex justify-center"><PhotoStage dog={dog} className="h-full" /></div>}
      />
    </div>
  );
}
