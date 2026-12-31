import { products } from "@/entities/product/shopProducts";
import type { PhotoPost, PostProduct } from "./types";

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60_000).toISOString();

function worn(productId: string): PostProduct[] {
  const product = products.find((other) => other.productId === productId);
  return product ? [{ productId, name: product.name, imageUrl: product.imageUrl, isActive: true }] : [];
}

const base = { isLiked: false, isSaved: false, isMine: false, isSimilar: false };

/** API를 연결하기 전에 화면을 보려고 넣은 예시. 사진은 상품 사진을 빌려 쓴다. 최신순이다. */
export const examplePhotoPosts = (): PhotoPost[] => [
  {
    ...base, postId: "example-bada", petName: "바다", breed: "golden_retriever", weightKg: 28, createdAt: hoursAgo(5), likeCount: 21,
    content: "큰 아이도 편하게 입어요. 산책 다녀와서도 안 벗으려고 해요.",
    imageUrls: ["/figma-1223/prod-padding-a.png"], products: worn("bc749f0d-e842-43b0-8378-7ebb9247f453"),
  },
  {
    ...base, postId: "example-bami", petName: "밤이", breed: "poodle", weightKg: 4.1, createdAt: hoursAgo(30), likeCount: 12,
    content: "첫눈 오는 날 산책했어요. 조끼 위로 하네스를 채울 수 있어서 편했어요.",
    imageUrls: ["/catalog/snow.png", "/catalog/side.png"], products: worn("310964d8-623b-406e-8e6c-61180748e307"),
  },
  {
    ...base, postId: "example-haru", petName: "하루", breed: "pomeranian", weightKg: 4, createdAt: hoursAgo(74), likeCount: 8,
    content: "햇볕 드는 자리를 제일 좋아해요.",
    imageUrls: ["/figma-1223/prod-dogi-mustang.png"], products: worn("39644be5-8709-4bcc-a28e-57fd3902bf53"),
  },
];
