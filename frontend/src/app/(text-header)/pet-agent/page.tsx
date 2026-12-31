import type { Viewport } from "next";
import { AgentFlow } from "@/features/pet-agent/components/AgentFlow";
import { RecommendationWorkspace } from "@/features/pet-agent/classic/components/RecommendationWorkspace";

/** 휴대폰 키보드가 올라오면 화면 높이를 줄여, 고정한 강아지와 입력칸이 함께 보이게 한다. */
export const viewport: Viewport = { interactiveWidget: "resizes-content" };

/** 이전 화면(features/pet-agent/classic)은 비교할 때만 /pet-agent?ui=classic으로 연다. */
export default async function PetAgentPage({ searchParams }: PageProps<"/pet-agent">) {
  const { ui } = await searchParams;
  return (
    <main className="flex flex-1 flex-col">
      {ui === "classic" ? <RecommendationWorkspace /> : <AgentFlow />}
    </main>
  );
}
