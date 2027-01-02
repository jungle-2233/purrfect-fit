import type { Metadata } from "next";
import { ShopHeader } from "@/components/ShopHeader";
import { HomeShowcase } from "@/features/catalog/components/HomeShowcase";
import { MissYou } from "@/features/pet-agent/miss-you/MissYou";

export const metadata: Metadata = { title: "쇼핑 | 이렇개딱맞냥" };

export default function ShopPage() {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <div className="bg-[#2c1c16] text-[#f9f3ee]">
        <div className="mx-auto flex h-[34px] max-w-[1280px] items-center justify-center gap-2 px-4 text-[12px] font-medium">
          <span>겨울 산책 준비 기획전 진행 중</span>
          <span className="text-[#9e8579]">|</span>
          <a href="#exhibitions" className="underline decoration-[#b89b8d] underline-offset-2 hover:text-white">
            기획전 모아보기
          </a>
        </div>
      </div>
      <ShopHeader />
      <main className="flex-1">
        <HomeShowcase />
      </main>
      <MissYou />
    </div>
  );
}
