import type { Metadata, Viewport } from "next";
import { AgentFlow } from "@/features/pet-agent/components/AgentFlow";

export const metadata: Metadata = { title: "AI 쇼핑 | 이렇개딱맞냥" };

/** 휴대폰 키보드가 올라오면 화면 높이를 줄여, 고정한 강아지와 입력칸이 함께 보이게 한다. */
export const viewport: Viewport = { interactiveWidget: "resizes-content" };

export default function PetAgentPage() {
  return (
    <main className="flex flex-1 flex-col">
      <AgentFlow />
    </main>
  );
}
