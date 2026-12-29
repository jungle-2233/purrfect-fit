import { useEffect, useMemo, useReducer, useState } from "react";
import type { DogOutfit } from "@/components/dog-3d/clothItem";
import type { useDogProfile } from "@/entities/pet/useDogProfile";
import type { ProductSizeVerdict } from "@/entities/product/sizeVerdict";
import {
  pickWornOption,
  readWornOption,
  useWornProduct,
  wearLinkedProduct,
  wearProduct,
} from "@/entities/product/wornProduct";
import { fetchProductClothes } from "./api";
import type { ShoppingRow, ShoppingTurnResponse } from "../types";
import { fittingText, sizeText } from "./sizeText";
import { NOTHING_WORN, tryOnReducer, wearingOf } from "./tryOnState";
import { askVerdict, lastVerdict } from "./verdicts";

const NOT_MADE = "이 옷은 아직 3D로 준비되지 않았어요";
const MAKING = "이 옷을 3D로 만드는 중이에요. 잠시 뒤에 다시 눌러 주세요";
const LOAD_FAILED = "옷을 불러오지 못했어요. 다시 눌러 주세요";
const WEAR_FAILED = "옷을 입히지 못했어요. 다시 눌러 주세요";
const VERDICT_WAIT_MS = 2_000; // 이만큼 기다려도 사이즈 판정이 없으면 먼저 입힌다

/** 입혀보기로 고른 상품의 3D 옷과 지금 고른 색상·사이즈. 처음 사이즈는 상품 상세와 같은 판정으로 고른다. */
export function useTryOn(
  profile: ReturnType<typeof useDogProfile>, table?: ShoppingRow[], measurements?: ShoppingTurnResponse["measurements"],
) {
  const productId = useWornProduct();
  const row = table?.find(r => productId && r.fittings?.[productId]);
  const fitting = productId ? row?.fittings?.[productId] : undefined;
  const [state, dispatch] = useReducer(tryOnReducer, NOTHING_WORN);
  const [shown, setShown] = useState<DogOutfit | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(wearLinkedProduct, []);

  useEffect(() => {
    dispatch({ type: "start", productId, picked: readWornOption() });
    if (productId === null) return;
    let ignore = false;
    const giveUp = (reason: string) => {
      if (ignore) return;
      setFailure(reason);
      wearProduct(null);
    };
    const timer = setTimeout(() => dispatch({ type: "late", productId }), VERDICT_WAIT_MS);
    fetchProductClothes(productId)
      .then(({ clothes, isMaking }) => {
        if (!clothes.length) return giveUp(isMaking ? MAKING : NOT_MADE);
        if (ignore) return;
        setFailure(null);
        dispatch({ type: "clothes", productId, clothes });
      })
      .catch(() => giveUp(LOAD_FAILED));
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [productId]);

  const isProfileLoading = profile.status === "loading";
  const dog = profile.status === "ready" ? profile.dog : null;
  useEffect(() => {
    if (productId === null || isProfileLoading) return;
    if (fitting) {
      dispatch({ type: "verdict", productId, verdict: fitting });
      return;
    }
    // 상품 상세 판정 API는 저장된 프로필만 읽는다. 대화 치수가 다르면 그 판정을 쓰지 않는다.
    if (measurements && (measurements.chestCm !== dog?.chestCm ||
      measurements.neckCm !== dog?.neckCm || measurements.backCm !== dog?.backCm)) {
      dispatch({ type: "verdict", productId, verdict: null });
      return;
    }
    let ignore = false;
    const follow = (verdict: ProductSizeVerdict | null) => {
      if (!ignore) dispatch({ type: "verdict", productId, verdict });
    };
    // 미리 받아 둔 판정이 있으면 기다리지 않고 입힌다. 새로 받은 판정이 다르면 그때 따른다.
    const known = dog && lastVerdict(dog, productId);
    if (known) follow(known);
    Promise.resolve(dog && askVerdict(dog, productId)).then(follow);
    return () => {
      ignore = true;
    };
  }, [productId, isProfileLoading, dog, fitting, measurements]);

  const worn = productId === null ? null : state.worn;
  const wearing = useMemo(() => wearingOf(worn), [worn]);
  const cloth = wearing?.cloth ?? null;
  const sizeLabel = wearing?.sizeLabel ?? null;
  const outfit = useMemo<DogOutfit | null>(
    () => (cloth && sizeLabel ? { item: cloth.item, sizeLabel, baseUrl: cloth.baseUrl } : null),
    [cloth, sizeLabel],
  );

  const isWorn = productId !== null && worn?.productId === productId; // 고른 옷을 이미 입었는지. 아직이면 색상과 사이즈는 앞 옷의 것이다
  const verdict = isWorn ? worn.verdict : null; // 다른 옷을 불러오는 동안에는 앞 옷의 판정을 보여 주지 않는다
  return {
    outfit,
    productId,
    colors: worn?.clothes ?? [],
    color: cloth?.color ?? null,
    verdict,
    /** 추천 사이즈 안내 */
    sizeText: fitting && sizeLabel && isWorn
      ? fittingText(fitting, sizeLabel, row?.chestCm, row?.previousChest)
      : sizeText(verdict),
    /** 고른 옷을 아직 불러오는 중인지. 그동안 outfit은 앞에 입은 옷이다. */
    isLoading: productId !== null && worn?.productId !== productId,
    /** 옷을 불러오거나 입히는 중인지. 처음 입히면 몇 초 걸린다. */
    isDressing: productId !== null && (worn?.productId !== productId || shown !== outfit),
    failure: productId === null ? failure : null,
    closeFailure: () => setFailure(null),
    pickColor(color: string) {
      dispatch({ type: "color", color });
      if (isWorn) pickWornOption({ color });
    },
    pickSize(next: string) {
      dispatch({ type: "size", sizeLabel: next });
      if (isWorn) pickWornOption({ sizeLabel: next });
    },
    onOutfitReady: setShown,
    onWearError() {
      setFailure(WEAR_FAILED);
      wearProduct(null);
    },
  };
}
