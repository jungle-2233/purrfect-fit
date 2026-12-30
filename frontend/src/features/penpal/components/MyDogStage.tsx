import { useState } from "react";
import { AnimatedDogViewer } from "@/components/dog-3d/AnimatedDogViewer";
import { EmptyFloor } from "@/components/dog-3d/EmptyFloor";
import { modelUrlOf } from "@/entities/pet/coatModels";
import type { DogProfile } from "@/entities/pet/types";
import { usePetModel } from "@/entities/pet/usePetModel";

/** 무대 위의 내 강아지. 사진으로 만든 3D가 없으면 비슷한 강아지를 보여 준다. className에는 높이를 적는다. */
export function MyDogStage({ dog, className = "h-[205px] lg:h-[420px]" }: { dog: DogProfile; className?: string }) {
  const { isLoading, model, customUrl } = usePetModel();
  const [still] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const { name, neckCm, chestCm, backCm, weightKg } = dog;
  return (
    <div className={`w-full [&_canvas]:size-full [&_canvas]:max-w-full ${className}`}>
      {isLoading ? <EmptyFloor /> : (
        // shortcut: 비슷한 강아지에는 사진에서 읽은 털색을 입히지 않는다. 고르는 규칙이 features/pet-agent에 있어 공통으로 옮긴 뒤에 쓴다.
        <AnimatedDogViewer
          baseUrl={customUrl ?? modelUrlOf(model?.baseModel ?? "curly-white")}
          label={`${name}의 3D 모습`}
          size={{ neckCm, chestCm, backCm, weightKg }}
          loadingMessage={`${name} 불러오는 중`}
          still={still}
          fallback={<EmptyFloor />}
        />
      )}
    </div>
  );
}
