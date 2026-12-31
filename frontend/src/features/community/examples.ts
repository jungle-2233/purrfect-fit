import { products } from "@/entities/product/shopProducts";
import type { Consult, PhotoPost, PostProduct, Purchase } from "./types";

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60_000).toISOString();

function worn(productId: string): PostProduct[] {
  const product = products.find((other) => other.productId === productId);
  return product ? [{ productId, name: product.name, imageUrl: product.imageUrl, isActive: true }] : [];
}

const base = { hashtags: [], isLiked: false, isSaved: false, isMine: false };

/** API를 연결하기 전에 화면을 보려고 넣은 예시. 사진은 상품 사진을 빌려 쓴다. 최신순이다. */
export const examplePhotoPosts = (): PhotoPost[] => [
  {
    ...base, postId: "example-bada", petName: "바다", breed: "golden_retriever", weightKg: 28, createdAt: hoursAgo(5), likeCount: 21,
    content: "큰 아이도 편하게 입어요. 산책 다녀와서도 안 벗으려고 해요.",
    imageUrls: ["/figma-1223/prod-padding-a.png"], products: worn("bc749f0d-e842-43b0-8378-7ebb9247f453"),
  },
  {
    ...base, postId: "example-bori", petName: "보리", breed: "poodle", weightKg: 4.2, createdAt: hoursAgo(30), likeCount: 13,
    content: "첫 패딩인데 산책 내내 잘 입고 있었어요. 조끼 위로 하네스를 채울 수 있어서 편해요.",
    imageUrls: ["/catalog/snow.png", "/catalog/side.png"], products: worn("310964d8-623b-406e-8e6c-61180748e307"),
  },
  {
    ...base, postId: "example-haru", petName: "하루", breed: "pomeranian", weightKg: 4, createdAt: hoursAgo(74), likeCount: 8,
    content: "햇볕 드는 자리를 제일 좋아해요. 털이 많은데도 답답해하지 않아요.",
    imageUrls: ["/figma-1223/prod-dogi-mustang.png"], products: worn("39644be5-8709-4bcc-a28e-57fd3902bf53"),
  },
  {
    ...base, postId: "example-dubu", petName: "두부", breed: "poodle", weightKg: 4.5, createdAt: hoursAgo(98), likeCount: 17,
    content: "오늘은 새 옷 입고 멋 부린 날!",
    imageUrls: ["/catalog/side.png"], products: [],
  },
  {
    ...base, postId: "example-bami", petName: "밤이", breed: "maltese", weightKg: 6.2, createdAt: hoursAgo(120), likeCount: 32,
    content: "꽃무늬가 정말 잘 어울려요. 산책할 때마다 예쁘다는 말을 들어요.",
    imageUrls: ["/figma-1223/prod-moyapet-vest.png"], products: worn("c9422494-27a5-49c8-b730-18c170ac1c99"),
  },
  {
    ...base, postId: "example-mango", petName: "망고", breed: "bichon", weightKg: 4.8, createdAt: hoursAgo(150), likeCount: 11,
    content: "트위드라 까슬할까 걱정했는데 안감이 부드러워요.",
    imageUrls: ["/figma-1223/prod-dogwag-tweed.png"], products: worn("88bc61b8-3e71-4d13-8ca3-655694bb7607"),
  },
  {
    ...base, postId: "example-choco", petName: "초코", breed: "dachshund", weightKg: 7, createdAt: hoursAgo(200), likeCount: 6,
    content: "허리가 길어서 늘 고민인데 이 하네스는 몸에 잘 맞았어요. 매일 산책 나가요.",
    imageUrls: ["/figma-1223/prod-petbeo-harness.png"], products: worn("c536a528-9a17-445b-8cd7-52ad51c749b4"),
  },
  {
    ...base, postId: "example-gureum", petName: "구름", breed: "maltese", weightKg: 3.1, createdAt: hoursAgo(260), likeCount: 27,
    content: "눈 오는 날 신발 신고 첫 산책! 처음엔 어색해하다가 금방 뛰어다녔어요.",
    imageUrls: ["/figma-1223/prod-snow-shoes.png"], products: worn("3267bcac-9b4f-43aa-82ce-c3ee471591be"),
  },
  {
    ...base, postId: "example-tori", petName: "토리", breed: "welsh_corgi", weightKg: 12, createdAt: hoursAgo(330), likeCount: 19,
    content: "다리가 짧아서 배가 덮이는 옷을 찾았어요. 따뜻해 보여요.",
    imageUrls: ["/figma-1223/prod-padding-b.png"], products: worn("9c9818a0-7221-4d4d-ae3a-21221d5ce66b"),
  },
  {
    ...base, postId: "example-sol", petName: "솔이", breed: "chihuahua", weightKg: 2.4, createdAt: hoursAgo(410), likeCount: 9,
    content: "추위를 많이 타서 집에서도 올인원을 입고 있어요.",
    imageUrls: ["/figma-1223/prod-fleece-allinone.png"], products: worn("e1ed3c45-7dd7-4b17-a1a1-2be2ce9adfce"),
  },
  {
    ...base, postId: "example-nuri", petName: "누리", breed: "shih_tzu", weightKg: 5.2, createdAt: hoursAgo(500), likeCount: 4,
    content: "병원 갈 때 쓰는 가방이에요. 창이 넓어서 밖을 구경해요.",
    imageUrls: ["/figma-1223/prod-gatigati-bag.png"], products: worn("b287d559-7e8a-418d-b88e-e5cb69066b63"),
  },
  {
    ...base, postId: "example-byeol", petName: "별이", breed: "maltipoo", weightKg: 4.9, createdAt: hoursAgo(620), likeCount: 15,
    content: "목까지 올라오는 패딩이라 겨울 산책이 든든해요.",
    imageUrls: ["/home/prod-dogeye-neckwarmer.png"], products: worn("5047062e-0e8e-476c-be72-ea29012289c4"),
  },
];

const bought = (productId: string, status: string): Purchase[] =>
  worn(productId).map((product) => ({ orderItemId: `example-${productId}`, status, product }));

/** 산 상품 예시. 배송 중인 하나는 태그 목록에 나오지 않아야 한다. */
export const examplePurchases = (): Purchase[] => [
  ...bought("bc749f0d-e842-43b0-8378-7ebb9247f453", "delivered"),
  ...bought("310964d8-623b-406e-8e6c-61180748e307", "delivered"),
  ...bought("39644be5-8709-4bcc-a28e-57fd3902bf53", "shipping"),
];

/** 답변을 기다리는 상담 하나와 답변이 끝난 상담 하나 */
export const exampleConsults = (): Consult[] => [
  { consultId: "example-paw", title: "산책 뒤에 발을 핥아요", sentTo: "regular", isAnswered: false },
  { consultId: "example-skin", title: "옷을 입으면 목 주변을 긁어요", sentTo: "regular", isAnswered: true },
];
