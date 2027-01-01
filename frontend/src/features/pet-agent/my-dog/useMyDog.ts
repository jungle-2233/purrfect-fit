import { useMemo } from "react";
import { modelUrlOf } from "@/entities/pet/coatModels";
import { lineText } from "@/entities/pet/dogLine";
import { usePetModel } from "@/entities/pet/usePetModel";
import { toStageLook } from "./stageLook";

/**
 * 보호자가 올린 사진으로 만든 강아지. 없으면 baseUrl에 기본 강아지를 그대로 돌려준다.
 * 이 강아지만의 3D(customUrl)는 만드는 데 1분쯤 걸린다. 그동안 첫 화면은 사진에서 오려 낸 강아지(sticker)나 올린 사진(photo)을,
 * 다른 화면은 비슷한 강아지를 보여준다. 만들지 못했으면(failure) 엉뚱한 견종이 나올 수 있어 모든 화면이 비슷한 강아지를 쓰지 않는다.
 */
export function useMyDog(defaultUrl: string) {
  const { isLoading, model, customUrl, isMakingCustom, failure, line, sticker, photo, retry } = usePetModel();
  const baseModel = model?.baseModel ?? null;
  const saved = model?.look ?? null;
  // 값이 같으면 같은 객체를 넘겨야 3D가 다시 계산하지 않는다.
  const look = useMemo(() => (baseModel && saved ? toStageLook(baseModel, saved) : null), [baseModel, saved]);
  return {
    isMakingCustom,
    failure,
    /** 만드는 동안 보여줄 말. 기다리는 사람이 많으면 앞에 몇 마리가 있는지 알려 준다. */
    makingMessage: lineText(line) ?? "내 강아지를 만드는 중이에요",
    sticker,
    photo,
    retry: () => void retry(),
    // 모양, 털, 색이 파일에 이미 들어 있어 look으로 바꾸지 않는다.
    ...(customUrl
      ? { isLoading: false, isMaking: false, baseUrl: customUrl, look: null }
      : { isLoading, isMaking: model?.status === "processing", baseUrl: baseModel ? modelUrlOf(baseModel) : defaultUrl, look }),
  };
}
