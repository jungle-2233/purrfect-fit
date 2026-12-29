export interface HomeBannerSlide {
  id: string;
  imageSrc: string;
  align: "center" | "left";
  theme: "light" | "dark";
  eyebrow: string;
  titleLines: string[];
  sub?: string;
  cta: string;
  href: string;
}

export const HOME_BANNERS: HomeBannerSlide[] = [
  {
    id: "winter-outerwear",
    imageSrc: "/home/banner-winter-outerwear.jpg",
    align: "center",
    theme: "light",
    eyebrow: "이렇개딱맞냥 시즌 기획전",
    titleLines: ["겨울 패딩 ·", "방한 조끼"],
    cta: "모아보기",
    href: "#popular",
  },
  {
    id: "snacks-holiday",
    imageSrc: "/home/banner-snacks-holiday.jpg",
    align: "left",
    theme: "dark",
    eyebrow: "사료 · 간식 특집",
    titleLines: ["처음이라면", "소포장부터"],
    sub: "부담 없이 시작하는 첫 급여 간식",
    cta: "보러가기",
    href: "#food-snack",
  },
  {
    id: "walk-gear",
    imageSrc: "/home/banner-walk-gear.jpg",
    align: "center",
    theme: "dark",
    eyebrow: "산책 · 외출",
    titleLines: ["가볍게 나서는", "겨울 산책"],
    sub: "H형 하네스 · 이동가방 · 눈길 신발",
    cta: "모아보기",
    href: "#popular",
  },
];

export interface HomeQuickCategory {
  label: string;
  href: string;
  imageSrc?: string;
  imageFit?: "cover" | "contain";
  highlight?: boolean;
  iconKind?: "profile";
}

export const HOME_QUICK_CATEGORIES: HomeQuickCategory[] = [
  { label: "맞춤추천", href: "#for-pet", imageSrc: "/figma-1223/kong-avatar.png", imageFit: "cover", highlight: true },
  { label: "내 옷장", href: "/pet-agent", imageSrc: "/catalog/vest.png", imageFit: "contain" },
  { label: "아이 프로필", href: "/dog-profile", iconKind: "profile" },
  { label: "사료", href: "/products?category=사료", imageSrc: "/figma-1223/prod-wisetail-food.png", imageFit: "contain" },
  { label: "소포장 간식", href: "/products?q=소포장", imageSrc: "/figma-1223/prod-thereal-salmon.png", imageFit: "contain" },
  { label: "겨울옷", href: "/products?q=방한", imageSrc: "/figma-1223/prod-dogi-mustang.png", imageFit: "cover" },
  { label: "하네스·산책", href: "/products?category=산책·외출", imageSrc: "/figma-1223/prod-petbeo-harness.png", imageFit: "cover" },
  { label: "이동가방", href: "/products?q=이동가방", imageSrc: "/figma-1223/prod-gatigati-bag.png", imageFit: "cover" },
];

export type BestTabKey = "all" | "wear" | "food" | "walk";

export const HOME_BEST_TABS: Array<{ key: BestTabKey; label: string }> = [
  { key: "all", label: "전체" },
  { key: "wear", label: "의류" },
  { key: "food", label: "사료·간식" },
  { key: "walk", label: "산책·외출" },
];
