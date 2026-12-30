import { Suspense } from "react";
import { Penpal } from "@/features/penpal/components/Penpal";

// 예시 데이터로 만든 미리 보기라 검색에 나오지 않게 한다. API를 연결하고 헤더에 아이콘을 넣을 때 robots를 뺀다.
export const metadata = { title: "개개팅 | 이렇개딱맞냥", robots: { index: false } };

export default function PenpalPage() {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={null}>
        <Penpal />
      </Suspense>
    </main>
  );
}
