import type { Metadata } from "next";
import { Noto_Sans_KR } from "next/font/google";
import { SiteHeader } from "@/components/SiteHeader";

const notoSansKr = Noto_Sans_KR({ subsets: ["latin"] });

export const metadata: Metadata = { title: "아이 프로필 | 이렇개 딱맞냥" };

// 시안의 색. 다른 화면에서도 쓰게 되면 globals.css로 옮긴다.
const colors =
  "[--brand:#4a2f27] [--chip:#f0dfd3] [--danger:#c4281f] [--field:#fcf8f5] [--line:#ebe3dd] [--notice:#f3e6dd] [--page:#f6ebe1] [--sub:#6b5d57]";

export default function DogProfileLayout({ children }: LayoutProps<"/dog-profile">) {
  return (
    <div className={`${notoSansKr.className} ${colors} flex-1 bg-(--page) text-[#2a211e]`}>
      <SiteHeader />
      <main className="mx-auto max-w-[1240px] px-5 pt-5 pb-16">{children}</main>
    </div>
  );
}
