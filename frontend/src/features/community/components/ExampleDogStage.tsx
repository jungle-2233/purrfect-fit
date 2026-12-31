import { useState } from "react";
import { AnimatedDogViewer } from "@/components/dog-3d/AnimatedDogViewer";
import { EmptyFloor } from "@/components/dog-3d/EmptyFloor";
import { modelUrlOf } from "@/entities/pet/coatModels";

const USUAL_SIZE = { neckCm: null, chestCm: null, backCm: null, weightKg: null };

/** 로그인 전이거나 강아지를 등록하지 않았을 때 보여 주는 기본 강아지 */
export function ExampleDogStage({ className }: { className: string }) {
  const [still] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  return (
    <div className={`w-full [&_canvas]:size-full [&_canvas]:max-w-full ${className}`}>
      <AnimatedDogViewer baseUrl={modelUrlOf("curly-white")} label="예시 강아지의 3D 모습" size={USUAL_SIZE}
        loadingMessage="강아지를 불러오는 중이에요" still={still} fallback={<EmptyFloor />} />
    </div>
  );
}
