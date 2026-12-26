import { Suspense } from "react";
import { ProductRegisterPage } from "@/features/seller/components/ProductRegisterPage";
import { SellerFrame } from "@/features/seller/components/SellerFrame";
import { ProductRegisterSkeletonBody, SELLER_PAGE_META } from "@/features/seller/components/SellerSkeletons";

function ProductRegisterFallback() {
  return (
    <SellerFrame {...SELLER_PAGE_META.productNew} activeHref="/seller/products/new" hideDefaultAction>
      <ProductRegisterSkeletonBody />
    </SellerFrame>
  );
}

export default function SellerProductNewRoute() {
  return (
    <Suspense fallback={<ProductRegisterFallback />}>
      <ProductRegisterPage />
    </Suspense>
  );
}
