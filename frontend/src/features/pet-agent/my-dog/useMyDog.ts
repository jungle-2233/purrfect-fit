import { useMemo } from "react";
import { modelUrlOf } from "@/entities/pet/coatModels";
import { changeCoat } from "@/entities/pet/petModel";
import { usePetModel } from "@/entities/pet/usePetModel";
import { toStageLook } from "./stageLook";

/** 보호자가 올린 사진으로 만든 강아지. 없으면 baseUrl에 기본 강아지를 그대로 돌려준다. */
export function useMyDog(defaultUrl: string) {
  const { isLoading, model, retry } = usePetModel();
  const baseModel = model?.baseModel ?? null;
  const saved = model?.look ?? null;
  // 값이 같으면 같은 객체를 넘겨야 3D가 다시 계산하지 않는다.
  const look = useMemo(() => (baseModel && saved ? toStageLook(baseModel, saved) : null), [baseModel, saved]);

  return {
    isLoading,
    isMaking: model?.status === "processing",
    /** 만들지 못했으면 그 이유. 이전 모습이 있으면 그대로 보여준다. */
    failure: model?.status === "failed" ? { reason: model.failureReason } : null,
    baseUrl: baseModel ? modelUrlOf(baseModel) : defaultUrl,
    look,
    coat: baseModel && saved ? saved.coat.length : null,
    isSimilar: saved?.isSimilar ?? false,
    changeCoat,
    retry,
  };
}
