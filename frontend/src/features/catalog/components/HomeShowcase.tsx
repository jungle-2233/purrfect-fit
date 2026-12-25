import Link from "next/link";
import { AssetImage } from "@/components/AssetImage";
import { selectProducts } from "@/features/catalog/catalog";
import { CategoryNav } from "@/features/catalog/components/CategoryNav";
import { HOME_FOOD_SNACK_IDS, HOME_POPULAR_IDS } from "@/features/catalog/homeData";
import { HomeBannerCarousel } from "./HomeBannerCarousel";
import { HomeBestSection } from "./HomeBestSection";
import { HomeFooter } from "./HomeFooter";
import { HomePersonalizedSection } from "./HomePersonalizedSection";
import { HomeProductCard } from "./HomeProductCard";
import { HomeQuickCategories } from "./HomeQuickCategories";

export function HomeShowcase() {
  const foodSnacks = selectProducts(HOME_FOOD_SNACK_IDS);
  const popularProducts = selectProducts(HOME_POPULAR_IDS);

  return (
    <div className="relative bg-white text-[#1f1917]">
      <CategoryNav showHomeShortcuts />

      <HomeBannerCarousel />
      <HomeQuickCategories />
      <HomePersonalizedSection />
      <HomeBestSection />

      <section id="food-snack" className="scroll-mt-[98px] border-t border-[#f1eeec] bg-white py-14 md:scroll-mt-[126px]">
        <div className="mx-auto max-w-[1280px] px-5 lg:px-8">
          <div className="flex items-end justify-between gap-2">
            <div>
              <h2 className="text-[24px] font-black tracking-[-0.025em] text-[#1f1917] sm:text-[26px]">
                사료·간식 둘러보기
              </h2>
              <p className="mt-1 text-[14px] text-[#786b63]">
                용량과 가격을 한눈에 비교해 보세요.
              </p>
            </div>
            <Link
              href="/products?category=간식"
              className="text-[13px] font-bold text-[#332a26] hover:underline"
            >
              전체보기 ›
            </Link>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-4 lg:gap-x-5">
            {foodSnacks.map((product) => (
              <HomeProductCard key={product.productId} product={product} />
            ))}
          </div>
        </div>
      </section>

      <section id="popular" className="scroll-mt-[98px] border-t border-[#f1eeec] bg-white py-14 md:scroll-mt-[126px]">
        <div className="mx-auto max-w-[1280px] px-5 lg:px-8">
          <div className="flex items-end justify-between gap-2">
            <div>
              <h2 className="text-[24px] font-black tracking-[-0.025em] text-[#1f1917] sm:text-[26px]">
                지금 많이 찾는 상품
              </h2>
              <p className="mt-1 text-[14px] text-[#786b63]">
                의류 · 하네스 · 이동가방 · 간식까지
              </p>
            </div>
            <Link
              href="/products"
              className="text-[13px] font-bold text-[#332a26] hover:underline"
            >
              상품 전체보기 ›
            </Link>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-4 lg:gap-x-5">
            {popularProducts.map((product) => (
              <HomeProductCard key={product.productId} product={product} />
            ))}
          </div>
        </div>
      </section>

      <HomeFooter />

      <Link
        href="/pet-agent"
        className="fixed bottom-6 right-6 z-30 flex items-center gap-2 rounded-full bg-brand py-[6px] pl-[6px] pr-4 text-[13px] font-bold text-white shadow-[0_10px_24px_rgba(40,22,15,0.28)] transition hover:-translate-y-0.5 hover:bg-brand-hover"
      >
        <AssetImage
          src="/figma-1223/kong-avatar.png"
          alt=""
          width={38}
          height={38}
          className="size-[38px] rounded-full bg-white object-cover"
        />
        <span>내 반려동물에게 물어보기</span>
      </Link>
    </div>
  );
}
