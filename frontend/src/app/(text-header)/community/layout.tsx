import type { Metadata } from "next";

// 임시: 상담에 예시 병원만 답해서 검색에 나오지 않게 한다. 실제 병원이 답하게 되면 robots와 아래 안내를 뺀다.
export const metadata: Metadata = { title: "커뮤니티 | 이렇개딱맞냥", robots: { index: false } };

/** 헤더 뒤까지 배경색을 채운다. 위쪽 여백은 글자 메뉴 헤더의 높이와 같다. */
export default function CommunityLayout({ children }: LayoutProps<"/community">) {
  return (
    <main className="-mt-[76px] flex flex-1 flex-col bg-personalized pt-[76px]">
      <p className="mx-4 mt-1 self-center rounded-full bg-warn-soft px-4 py-1.5 text-center text-[13px] font-semibold text-warn">
        상담은 시험 중이에요. 지금은 예시 병원만 답변해요.
      </p>
      <div className="mx-auto w-full max-w-[1440px] flex-1 px-4 pt-4 pb-8 sm:px-6 xl:px-[120px]">{children}</div>
    </main>
  );
}
