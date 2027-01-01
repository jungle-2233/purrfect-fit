import { useContext } from "react";
import { toMemberDog } from "@/entities/pet/memberDog";
import type { ProductSizeVerdict, SizeVerdict } from "@/entities/product/sizeVerdict";
import { categoryName, type PurchaseProduct } from "@/entities/product/api";
import { lastVerdict } from "@/entities/product/askVerdict";
import { useSizeVerdict, type SizeVerdictState } from "@/entities/product/useSizeVerdict";
import { useSnackVerdicts } from "@/entities/product/useSnackVerdicts";
import { useProductReviews } from "@/entities/review/useProductReviews";
import { PageProfile } from "../pageProfile";
import { conversationSizeConclusion, defaultSizeId, legPoint, reviewPoint, sizeConclusion, sizeInUse, snackConclusion, summaryPoints, type Conclusion, type ConversationFitting } from "../productConclusion";

// 간식 판정 API가 받는 분류
const EDIBLE = ["food", "snack", "health"].map(categoryName);

export type ConclusionState = Conclusion & { role?: "status" | "alert" };

/** 상품 창의 결론, 추천 사이즈, 처음에 골라 둘 사이즈, 결론에서 말하는 사이즈의 판정, 모든 사이즈의 판정. sizeId는 직접 고른 사이즈이고, 아직 고르지 않았으면 undefined다. */
export function useProductConclusion(item: PurchaseProduct, sizeId: string | null | undefined, fitting?: ConversationFitting): { conclusion: ConclusionState; recommendedSizeId: string | null; initialSizeId: string | null; size?: SizeVerdict; verdict: ProductSizeVerdict | null } {
  const profile = useContext(PageProfile);
  const pet = profile.status === "ready" ? profile.dog : null;
  const dog = pet && toMemberDog(pet);
  const isSized = item.option === "사이즈";
  const isEdible = EDIBLE.includes(item.category);
  const asked = useSizeVerdict(isSized && !fitting ? pet : null, item.productId);
  // 입혀 보려고 받아 둔 판정이 있으면 먼저 보여 주고, 새 판정이 오면 바꾼다.
  const known = isSized && !fitting && pet && asked.status !== "ready" ? lastVerdict(pet, item.productId) : undefined;
  const size: SizeVerdictState = fitting
    ? fitting.verdict ? { status: "ready", verdict: fitting.verdict } : { status: "failed" }
    : known ? { status: "ready", verdict: known } : asked;
  const snack = useSnackVerdicts(isEdible ? dog : null, isEdible ? [item.productId] : [])?.[item.productId];
  const reviews = useProductReviews(item.productId, dog?.petId ?? null);

  const recommendedSizeId = size.status === "ready" && !fitting?.previousChest ? size.verdict.recommendedSizeId : null;
  const initialSizeId = size.status === "ready" && !fitting?.previousChest ? defaultSizeId(size.verdict) : null;
  const shownSize = size.status === "ready"
    ? fitting && sizeId ? size.verdict.sizes.find(candidate => candidate.sizeId === sizeId) : sizeInUse(size.verdict, sizeId ?? null)
    : undefined;
  const extra = [reviewPoint(reviews, isSized), ...summaryPoints(reviews), isSized ? legPoint(item.tags, dog) : null].filter((point) => point !== null);
  const done = (conclusion: ConclusionState) => {
    // 시안 순서: 판정 → 후기 → 나머지
    const [first, ...rest] = conclusion.points;
    return { conclusion: { ...conclusion, points: first ? [first, ...extra, ...rest] : extra }, recommendedSizeId, initialSizeId, size: shownSize, verdict: size.status === "ready" ? size.verdict : null };
  };

  if (!isSized && !isEdible) return done({ title: [item.name, ""], points: [] });
  if (isSized && fitting && dog) return done(conversationSizeConclusion(fitting, item, dog, sizeId ?? null));
  const [subject, question] = isSized ? ["우리 아이한테", "맞는지 볼까요?"] : ["우리 아이가", "먹어도 되는지 볼까요?"];
  if (profile.status === "failed") return done({ role: "alert", title: ["아이 프로필을", "불러오지 못했어요"], points: [] });
  if (profile.status === "ready" && !dog) {
    return done({
      title: [subject, question], points: [],
      link: profile.needsLogin ? { href: "/login?next=/pet-agent", text: "로그인하고 확인하기" } : { href: "/dog-profile", text: "아이 프로필 등록하기" },
    });
  }
  if (!dog || (isSized ? size.status === "loading" : !snack)) return done({ role: "status", title: ["우리 아이한테", "맞춰 보는 중이에요"], points: [] });
  if (isSized && size.status === "ready") return done(sizeConclusion(size.verdict, item, dog, sizeId ?? null));
  if (!isSized && snack && snack !== "failed") return done(snackConclusion(snack, item, dog));
  return done({ role: "alert", title: ["판정을", "불러오지 못했어요"], points: [], note: "창을 닫고 다시 열어 주세요." });
}
