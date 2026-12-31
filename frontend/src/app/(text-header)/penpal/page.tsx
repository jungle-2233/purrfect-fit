import { Suspense } from "react";
import { Penpal } from "@/features/penpal/components/Penpal";

export const metadata = { title: "개개팅 | 이렇개딱맞냥" };

export default function PenpalPage() {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={null}>
        <Penpal />
      </Suspense>
    </main>
  );
}
