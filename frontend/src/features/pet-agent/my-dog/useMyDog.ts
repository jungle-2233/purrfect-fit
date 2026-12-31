import { useMemo } from "react";
import { modelUrlOf } from "@/entities/pet/coatModels";
import { lineText } from "@/entities/pet/dogLine";
import { usePetModel } from "@/entities/pet/usePetModel";
import { toStageLook } from "./stageLook";

/**
 * 보호자가 올린 사진으로 만든 강아지. 없으면 baseUrl에 기본 강아지를 그대로 돌려준다.
 * 이 강아지만의 3D(customUrl)는 만드는 데 1분쯤 걸린다. 그동안 첫 화면은 사진에서 오려 낸 강아지(sticker)를,
 * 다른 화면과 사진을 오려 내지 못했을 때는 비슷한 강아지를 보여준다.
 */
export function useMyDog(defaultUrl: string) {
  const { isLoading, model, customUrl, isMakingCustom, line, sticker, retry, changeCoat } = usePetModel();
  const makingMessage = lineText(line) ?? "내 강아지를 만드는 중이에요";
  const baseModel = model?.baseModel ?? null;
  const saved = model?.look ?? null;
  // 값이 같으면 같은 객체를 넘겨야 3D가 다시 계산하지 않는다.
  const look = useMemo(() => (baseModel && saved ? toStageLook(baseModel, saved) : null), [baseModel, saved]);

  if (customUrl) {
    // 모양, 털, 색이 파일에 이미 들어 있어 look과 털 길이로 바꾸지 않는다.
    return { isLoading: false, isMaking: false, failure: null, baseUrl: customUrl, look: null, coat: null, isSimilar: false, isMakingCustom, makingMessage, sticker, changeCoat, retry };
  }
  return {
    isLoading,
    isMaking: model?.status === "processing",
    /** 만들지 못했으면 그 이유. 이전 모습이 있으면 그대로 보여준다. */
    failure: model?.status === "failed" ? { reason: model.failureReason } : null,
    baseUrl: baseModel ? modelUrlOf(baseModel) : defaultUrl,
    look,
    coat: baseModel && saved ? saved.coat.length : null,
    isSimilar: saved?.isSimilar ?? false,
    isMakingCustom,
    /** 만드는 동안 보여줄 말. 기다리는 사람이 많으면 앞에 몇 마리가 있는지 알려 준다. */
    makingMessage,
    sticker,
    changeCoat,
    retry,
  };
}
