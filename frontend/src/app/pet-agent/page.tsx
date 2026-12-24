import { ShopHeader } from "@/components/ShopHeader";
import { RecommendationWorkspace } from "@/features/pet-agent/components/RecommendationWorkspace";

export default function PetAgentPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <ShopHeader />
      <main className="flex-1">
        <RecommendationWorkspace />
      </main>
    </div>
  );
}
