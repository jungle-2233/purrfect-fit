import { Suspense } from "react";
import { SellerFrame } from "@/features/seller/components/SellerFrame";
import { SellerInspectionsPage } from "@/features/seller/components/SellerInspectionsPage";
import { InspectionsSkeletonBody, SELLER_PAGE_META } from "@/features/seller/components/SellerSkeletons";

function InspectionsFallback() {
  return (
    <SellerFrame {...SELLER_PAGE_META.inspections} activeHref="/seller/inspections">
      <InspectionsSkeletonBody />
    </SellerFrame>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<InspectionsFallback />}>
      <SellerInspectionsPage />
    </Suspense>
  );
}
