/** 글에 붙은 상품. 글쓴이가 실제로 산 상품만 붙는다. */
export type PostProduct = { productId: string; name: string; imageUrl: string; isActive: boolean };

/** 사진 글. 백엔드 community의 PostRead와 이름을 맞춘다. 견종과 몸무게는 글을 쓸 때의 값이다. */
export type PhotoPost = {
  postId: string;
  petName: string;
  breed: string | null;
  weightKg: number | null;
  content: string | null;
  imageUrls: string[];
  products: PostProduct[];
  likeCount: number;
  isLiked: boolean;
  isSaved: boolean;
  isMine: boolean;
  createdAt: string;
};

export type Reaction = "like" | "save";

/** 피드에서 고른 조건 */
export type FeedView = {
  who: "all" | "similar" | "saved";
  sort: "latest" | "popular";
  /** 찾는 말. 비어 있으면 모두 보여 준다. */
  query: string;
};

/** 수의사에게 보낸 내 상담 */
export type Consult = {
  consultId: string;
  title: string;
  /** regular: 단골 병원에만, everyone: 다른 수의사에게도 보냈다. */
  sentTo: "regular" | "everyone";
  isAnswered: boolean;
};
