import type { useDogProfile } from "@/entities/pet/useDogProfile";
import type { PurchaseProduct } from "@/entities/product/api";
import type { ProductSizeVerdict } from "@/entities/product/sizeVerdict";
import { recommendedSizeText, sizeVerdictText } from "@/entities/product/sizeVerdictText";
import type { SizeVerdictState } from "@/entities/product/useSizeVerdict";

export type ClothingVerdict = {
  title: string;
  lines: string[];
  role?: "status" | "alert";
  badge?: { text: string; verdict: ProductSizeVerdict["verdict"] };
  link?: { href: string; text: string };
  /** "추천 사이즈" 칸의 글. needsCheck면 주의 색으로 보여 준다. */
  size: { text: string; needsCheck: boolean };
  /** 미리 골라 둘 추천 사이즈 이름 */
  recommended: string | null;
};

/** 판정은 서버가 한다. 아이 프로필과 판정을 불러온 상태를 상세 창에 쓸 글로 바꾸기만 한다. */
export function clothingVerdict(
  profile: ReturnType<typeof useDogProfile>,
  state: SizeVerdictState,
  item: PurchaseProduct,
): ClothingVerdict {
  const notice = (title: string, size: string, more: Partial<ClothingVerdict> = {}): ClothingVerdict =>
    ({ title, lines: [], size: { text: size, needsCheck: true }, recommended: null, ...more });

  if (profile.status === "loading") return notice("우리 아이 정보를 확인하는 중이에요.", "확인하는 중", { role: "status" });
  if (profile.status === "failed") return notice("아이 프로필을 불러오지 못했어요. 새로고침해 주세요.", "불러오지 못했어요", { role: "alert" });
  if (profile.needsLogin) {
    return notice("로그인하면 아이 치수와 옷 치수를 비교해 드려요.", "로그인이 필요해요", { link: { href: "/login?next=/pet-agent", text: "로그인하기" } });
  }
  if (!profile.dog) {
    return notice("아이 프로필을 먼저 등록해 주세요.", "프로필이 필요해요", { link: { href: "/dog-profile", text: "프로필 등록하기" } });
  }
  if (state.status === "loading") return notice("사이즈를 확인하는 중이에요.", "확인하는 중", { role: "status" });
  if (state.status === "failed") {
    return notice("사이즈 판정을 불러오지 못했어요. 창을 닫고 다시 열어 주세요.", "불러오지 못했어요", { role: "alert" });
  }

  const { verdict } = state;
  const { badge, title, lines, missing } = sizeVerdictText(verdict, item, profile.dog);
  const { text, canBuy } = recommendedSizeText(verdict, item);
  return {
    title,
    lines,
    badge: { text: badge, verdict: verdict.verdict },
    link: { href: "/dog-profile", text: missing.length > 0 ? "아이 치수 넣기" : "아이 치수 고치기" },
    size: { text, needsCheck: !canBuy },
    recommended: verdict.sizes.find(({ sizeId }) => sizeId === verdict.recommendedSizeId)?.sizeLabel ?? null,
  };
}
