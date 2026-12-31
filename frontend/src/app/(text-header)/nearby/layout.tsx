import type { ReactNode } from "react";
import { NearbyHistory } from "@/features/nearby/components/NearbyHistory";

export default function NearbyLayout({ children }: { children: ReactNode }) {
  return <NearbyHistory>{children}</NearbyHistory>;
}
