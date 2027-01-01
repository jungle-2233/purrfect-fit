import { CommunityHome } from "@/features/community/components/CommunityHome";
import { HospitalFinder } from "@/features/nearby/components/HospitalFinder";

export default function CommunityPage() {
  return <CommunityHome hospitals={<HospitalFinder />} />;
}
