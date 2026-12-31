import { Suspense } from "react";
import { Walks } from "@/features/walk/components/Walks";

// 만남 위치를 확정하기 전이라 검색에 나오지 않게 한다. 공개할 때 robots와 화면 위의 "시험 중" 안내를 뺀다.
export const metadata = { title: "산책 모임 | 이렇개딱맞냥", robots: { index: false } };

export default function WalkPage() {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={null}>
        <Walks />
      </Suspense>
    </main>
  );
}
