import { Suspense } from "react";
import { Walks } from "@/features/walk/components/Walks";

export const metadata = { title: "산책 모임 | 이렇개딱맞냥" };

export default function WalkPage() {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={null}>
        <Walks />
      </Suspense>
    </main>
  );
}
