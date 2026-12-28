import type { Metadata } from "next";
import { FrequentSection } from "@/features/my-page/components/FrequentSection";
import { MyPageFrame } from "@/features/my-page/components/MyPageFrame";

export const metadata: Metadata = { title: "자주 구매 | 이렇개딱맞냥" };

export default function FrequentRoute() {
  return (
    <MyPageFrame title="자주 구매">
      <FrequentSection />
    </MyPageFrame>
  );
}
