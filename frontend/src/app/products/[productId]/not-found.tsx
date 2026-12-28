import Link from "next/link";

export default function MissingProduct() {
  return <div className="py-24 text-center">
    <h1 className="mb-5 text-xl font-bold">상품이 없거나 판매가 중단됐어요.</h1>
    <Link className="underline" href="/products">상품 목록으로</Link>
  </div>;
}
