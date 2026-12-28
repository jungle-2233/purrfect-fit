import { ShopHeader } from "@/components/ShopHeader";
import { ProductOptions } from "@/features/catalog/components/ProductOptions";
import { SnackVerdictCard } from "@/features/catalog/components/SnackVerdictCard";
import { ProductDialogParts } from "@/features/pet-agent/components/ProductDialogParts";
import { RecommendationWorkspace } from "@/features/pet-agent/components/RecommendationWorkspace";

export default function PetAgentPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <ShopHeader />
      <main className="flex-1">
        <ProductDialogParts Options={ProductOptions} SnackVerdict={SnackVerdictCard}>
          <RecommendationWorkspace />
        </ProductDialogParts>
      </main>
    </div>
  );
}
