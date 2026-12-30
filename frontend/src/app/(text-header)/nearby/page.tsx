import { ShopLayout } from "@/components/ShopLayout";
import { Nearby } from "@/features/nearby/components/Nearby";

export const metadata = { title: "내 주변 | 이렇개딱맞냥" };

export default function NearbyPage() {
  return (
    <ShopLayout>
      <Nearby />
    </ShopLayout>
  );
}
