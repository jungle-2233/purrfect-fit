import { ShopHeader } from "@/components/ShopHeader";
import { ProductOptions } from "@/features/catalog/components/ProductOptions";
import { SnackVerdictCard } from "@/features/catalog/components/SnackVerdictCard";
import { AgentFlow } from "@/features/pet-agent/components/AgentFlow";
import { ProductDialogParts } from "@/features/pet-agent/components/ProductDialogParts";
import { RecommendationWorkspace } from "@/features/pet-agent/classic/components/RecommendationWorkspace";

/** 이전 화면(features/pet-agent/classic)은 비교할 때만 /pet-agent?ui=classic으로 연다. */
export default async function PetAgentPage({ searchParams }: PageProps<"/pet-agent">) {
  const { ui } = await searchParams;
  return (
    <div className="flex min-h-screen flex-col">
      <ShopHeader />
      <main className="flex flex-1 flex-col">
        {ui === "classic" ? (
          <ProductDialogParts Options={ProductOptions} SnackVerdict={SnackVerdictCard}>
            <RecommendationWorkspace />
          </ProductDialogParts>
        ) : <AgentFlow />}
      </main>
    </div>
  );
}
