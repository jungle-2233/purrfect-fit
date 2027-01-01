import { useState } from "react";
import { AnimatedDogViewer } from "./AnimatedDogViewer";
import type { DogOutfit } from "./clothItem";
import { EmptyFloor } from "./EmptyFloor";
import { modelUrlOf } from "@/entities/pet/coatModels";
import type { DogProfile } from "@/entities/pet/types";
import { usePetModel } from "@/entities/pet/usePetModel";

/**
 * 무대 위의 내 강아지. 사진으로 만든 3D가 없으면 비슷한 강아지를 보여 준다. className에는 높이를 적는다. outfit은 입힐 옷이고, 바꿀 때만 새 객체를 넘긴다.
 * isPlaying: 이 강아지가 들판에 나가 노는 중인지. 그동안 3D가 더 좋게 다시 만들어지면 돌아온 뒤에 바꾼다. 바로 바꾸면 들판이 닫혔다가 다시 열린다.
 */
export function MyDogStage({ dog, outfit = null, className = "h-[205px] lg:h-[420px]", isPlaying = false }: { dog: DogProfile; outfit?: DogOutfit | null; className?: string; isPlaying?: boolean }) {
  const { isLoading, model, customUrl: latestUrl } = usePetModel();
  const [customUrl, setCustomUrl] = useState(latestUrl);
  if (customUrl !== latestUrl && !(isPlaying && customUrl)) setCustomUrl(latestUrl);
  const [still] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const { name, neckCm, chestCm, backCm, weightKg } = dog;
  return (
    <div className={`w-full [&_canvas]:size-full [&_canvas]:max-w-full ${className}`}>
      {isLoading ? <EmptyFloor /> : (
        // shortcut: 비슷한 강아지에는 사진에서 읽은 털색을 입히지 않는다. 고르는 규칙이 features/pet-agent에 있어 공통으로 옮긴 뒤에 쓴다.
        <AnimatedDogViewer
          baseUrl={customUrl ?? modelUrlOf(model?.baseModel ?? "curly-white")}
          label={`${name}의 3D 모습`}
          outfit={outfit}
          size={{ neckCm, chestCm, backCm, weightKg }}
          loadingMessage={`${name} 불러오는 중`}
          still={still}
          fallback={<EmptyFloor />}
        />
      )}
    </div>
  );
}
