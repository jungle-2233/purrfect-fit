import { fetchProduct } from "@/features/size-check/api";
import { SizeCheck } from "@/features/size-check/components/SizeCheck";

// 상품 상세 화면이 생기면 SizeCheck를 그쪽으로 옮기고 이 주소는 지운다.
export default async function SizeCheckPage() {
  return <SizeCheck product={await fetchProduct()} />;
}
