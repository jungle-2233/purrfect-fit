import { ShopHeader } from "@/components/ShopHeader";
import { AgentFlow } from "@/features/pet-agent/components/AgentFlow";
import { RecommendationWorkspace } from "@/features/pet-agent/classic/components/RecommendationWorkspace";

/** 이전 화면(features/pet-agent/classic)은 비교할 때만 /pet-agent?ui=classic으로 연다. */
export default async function PetAgentPage({ searchParams }: PageProps<"/pet-agent">) {
  const { ui } = await searchParams;
  return (
    <div className="flex min-h-screen flex-col">
      <ShopHeader isText />
      <main className="flex flex-1 flex-col">
        {ui === "classic" ? <RecommendationWorkspace /> : <AgentFlow />}
      </main>
    </div>
  );
}
