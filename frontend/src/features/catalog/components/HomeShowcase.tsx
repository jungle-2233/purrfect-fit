import Link from "next/link";

import { featured, selectProducts } from "@/features/catalog/catalog";
import { CategoryNav } from "@/features/catalog/components/CategoryNav";
import { ProductGrid } from "@/features/catalog/components/ProductGrid";

const QUICK_MENUS = [
  { title: "콩이 맞춤 탐색", desc: "치수와 원료 기준", href: "/pet-agent" },
  { title: "내 옷장", desc: "산 옷 입혀보기", href: "/pet-agent" },
  { title: "내 반려동물", desc: "치수 · 알레르기 · 용품", href: "/login" },
  { title: "소포장 간식", desc: "부담 없는 첫 급여", href: "/products?q=소포장" },
  { title: "겨울옷", desc: "방한복과 신발", href: "/products?q=방한" },
  { title: "인기 상품", desc: "많이 본 상품", href: "/products" },
];

export function HomeShowcase() {
  return (
    <div className="relative min-h-[calc(100vh-76px)] bg-background pb-24">
      <CategoryNav />

      <div className="mx-auto max-w-[1440px] space-y-6 px-6 pt-6 xl:px-[120px]">
        <section className="shadow-pawfit grid overflow-hidden rounded-[24px] bg-[#efe0d2] md:grid-cols-[1fr_1.1fr]">
          <div className="flex flex-col justify-center px-8 py-10 md:px-12">
            <span className="inline-block w-fit rounded-full bg-white/80 px-3 py-1 text-[12px] font-bold text-brand">
              겨울 여행 기획전 (예시 화면)
            </span>
            <h1 className="mt-4 text-[34px] font-black leading-[1.2] tracking-[-0.02em] text-foreground">
              겨울 여행,
              <br />
              따뜻하게 준비하세요
            </h1>
            <p className="mt-2.5 text-[15px] text-foreground-muted">
              패딩 조끼부터 신발, 간식까지 조건별로 살펴보세요.
            </p>
            <div className="mt-6 flex flex-wrap gap-2.5">
              <Link
                href="/pet-agent"
                className="rounded-full bg-brand px-6 py-3 text-[14px] font-bold text-white transition hover:bg-brand-hover"
              >
                콩이에게 물어보기 ›
              </Link>
            </div>
          </div>

          <div className="relative flex min-h-[260px] items-center justify-center bg-[#e5d2c0] p-6">
            <img
              src="/figma-1223/kong-front.png"
              alt="콩이 미리보기"
              width={260}
              height={320}
              className="h-[260px] w-auto object-contain"
            />
          </div>
        </section>

        <section className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
          {QUICK_MENUS.map((menu) => (
            <Link
              key={menu.title}
              href={menu.href}
              className="shadow-pawfit-sm flex flex-col justify-between rounded-[18px] bg-white/70 px-4 py-3.5 transition hover:bg-white"
            >
              <div className="flex items-center justify-between text-[13px] font-bold text-foreground">
                <span>{menu.title}</span>
                <span className="text-foreground-muted">›</span>
              </div>
              <p className="mt-1 text-[11px] text-foreground-muted">{menu.desc}</p>
            </Link>
          ))}
        </section>

        <section className="space-y-3 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[22px] font-black text-foreground">
                콩이를 위한 상품
              </h2>
              <p className="text-[13px] text-foreground-muted">
                예시 카탈로그 미리보기 · 세부 근거와 안전 필터는 콩이 에이전트 화면에서 확인합니다.
              </p>
            </div>
            <Link
              href="/products"
              className="rounded-full bg-white/80 px-3.5 py-1.5 text-[12px] font-bold text-brand hover:bg-white"
            >
              전체 상품 보기 ›
            </Link>
          </div>

          <ProductGrid items={selectProducts(featured)} />
        </section>
      </div>

      <Link
        href="/pet-agent"
        className="shadow-pawfit fixed bottom-6 right-6 z-30 flex items-center gap-2.5 rounded-full bg-brand py-2 pl-2 pr-5 text-[14px] font-bold text-white transition hover:bg-brand-hover"
      >
        <img
          src="/figma-1223/kong-avatar.png"
          alt=""
          width={36}
          height={36}
          className="size-[36px] rounded-full bg-white object-cover"
        />
        <span>콩이에게 물어보기</span>
      </Link>
    </div>
  );
}
