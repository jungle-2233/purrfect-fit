import Link from "next/link";
import { AssetImage } from "@/components/AssetImage";
import { CategoryNav } from "@/features/catalog/components/CategoryNav";
import { AskPetLabel } from "./AskPetLabel";
import { HomeBannerCarousel } from "./HomeBannerCarousel";
import { HomeShelves } from "./HomeShelves";
import { HomeFooter } from "./HomeFooter";
import { HomePersonalizedSection } from "./HomePersonalizedSection";
import { HomeQuickCategories } from "./HomeQuickCategories";

export function HomeShowcase() {
  return (
    <div className="relative bg-white text-[#1f1917]">
      <CategoryNav showHomeShortcuts />

      <HomeBannerCarousel />
      <HomeQuickCategories />
      <HomePersonalizedSection />
      <HomeShelves />
      <HomeFooter />

      <Link
        href="/pet-agent"
        data-ask-pet
        className="fixed bottom-6 right-6 z-30 flex items-center gap-2 rounded-full bg-brand py-[6px] pl-[6px] pr-4 text-[13px] font-bold text-white shadow-[0_10px_24px_rgba(40,22,15,0.28)] transition hover:-translate-y-0.5 hover:bg-brand-hover"
      >
        <AssetImage
          src="/figma-1223/kong-avatar.png"
          alt=""
          width={38}
          height={38}
          className="size-[38px] rounded-full bg-white object-cover"
        />
        <span><AskPetLabel /></span>
      </Link>
    </div>
  );
}
