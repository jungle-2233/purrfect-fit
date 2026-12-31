import type { Metadata } from "next";
import { CommunityMenu } from "@/features/community/components/CommunityMenu";

// 예시 데이터로 만든 미리 보기라 검색에 나오지 않게 한다. API를 연결할 때 robots와 아래 안내를 뺀다.
export const metadata: Metadata = { title: "커뮤니티 | 이렇개딱맞냥", robots: { index: false } };

export default function CommunityLayout({ children }: LayoutProps<"/community">) {
  return (
    <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-10 sm:px-6 xl:px-[120px]">
      <p className="mx-auto mb-4 w-fit rounded-full bg-warn-soft px-4 py-1.5 text-center text-[13px] font-semibold text-warn">
        미리 보기예요. 글과 답변은 예시이고, 쓴 글은 새로고침하면 사라져요.
      </p>
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <CommunityMenu />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </main>
  );
}
