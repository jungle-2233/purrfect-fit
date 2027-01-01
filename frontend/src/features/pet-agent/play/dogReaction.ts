import type { DogReaction, FoodReaction } from "@/components/dog-3d/AnimatedDogViewer";
import type { SizeVerdict } from "@/entities/product/sizeVerdict";
import type { ShoppingProduct } from "../types";

const ENOUGH_CM = 5; // 여유 5cm까지는 남아서 걸리는 일이 없다. 여기서 걸렸다면 여유가 모자란 것이다(sizeText.ts와 같은 기준)

/**
 * 입혀 본 사이즈의 판정에 맞는 몸짓. 맞는지 여기서 새로 정하지 않는다.
 * 애매하거나 모를 때 좋아하는 몸짓을 하면 맞는 옷으로 보이므로 갸웃만 한다.
 */
export function sizeReaction(size: Pick<SizeVerdict, "verdict" | "neck" | "chest" | "back">): DogReaction {
  if (size.verdict === "fit") return "spin";
  if (size.verdict !== "unfit") return "puzzled";
  const slacks = [size.neck, size.chest, size.back].flatMap(({ verdict, slackCm }) => (verdict === "unfit" && slackCm !== null ? [slackCm] : []));
  if (!slacks.length) return "puzzled";
  return slacks.some((cm) => cm <= ENOUGH_CM) ? "wriggle" : "loose"; // 한 곳이라도 끼면 못 입는다
}

/** 먹거리의 알레르기 확인 결과에 맞는 몸짓. 안전하다고 확인된 것만 냄새를 맡고 먹는다. */
export function foodReaction({ status }: Pick<ShoppingProduct["allergy"], "status">): FoodReaction {
  if (status === "safe") return "sniff";
  return status === "has" ? "refuse" : "puzzled";
}
