import type { ReactNode } from "react";
import { Noto_Sans_KR } from "next/font/google";
import { ShopHeader } from "./ShopHeader";

const notoSansKr = Noto_Sans_KR({ subsets: ["latin"] });

// 시안의 색. globals.css의 팀 공통 색과 값이 조금 달라 여기에만 적용한다.
const colors =
  "[--brand:#4a2f27] [--chip:#f0dfd3] [--danger:#c4281f] [--field:#fcf8f5] [--line:#ebe3dd] [--notice:#f3e6dd] [--page:#f6ebe1] [--sub:#6b5d57]";

export function ShopLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* 메인과 똑같이 보이도록 이 레이아웃의 글꼴과 색 밖에 둔다. */}
      <ShopHeader isText />
      <div className={`${notoSansKr.className} ${colors} flex-1 -mt-[108px] bg-(--page) pt-[108px] text-[#2a211e] md:-mt-[76px] md:pt-[76px]`}>
        <main className="mx-auto max-w-[1240px] px-5 pt-5 pb-16">{children}</main>
      </div>
    </>
  );
}
