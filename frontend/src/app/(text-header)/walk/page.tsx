import { Suspense } from "react";
import { Walks } from "@/features/walk/components/Walks";

// 예시 데이터로 만든 미리 보기라 검색에 나오지 않게 한다. API를 연결할 때 robots를 뺀다.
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
