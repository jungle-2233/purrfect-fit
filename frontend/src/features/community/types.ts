import type { DogProfile } from "@/entities/pet/types";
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
  /** "#"을 뺀 말 */
  hashtags: string[];
  products: PostProduct[];
  likeCount: number;
  isLiked: boolean;
  isSaved: boolean;
  isMine: boolean;
  /** 우리 아이와 비슷한 점. 강아지 없이 불러왔거나 내 글이면 비어 있다. */
  similarBy: ("breed" | "weight")[];
  /** 신고가 쌓여 나에게만 보이는 내 글 */
  isHidden: boolean;
  createdAt: string;
};

/** 주문한 상품 하나. 백엔드 orders의 PurchaseRead에서 쓰는 칸만 적었다. status는 배송 상태이고 delivered(배송 완료)만 글에 태그할 수 있다. */
export type Purchase = { orderItemId: string; productId: string; status: string; name: string; imageUrl: string };

/** 올릴 글. 사진은 줄인 사진의 data URL이다. */
export type PostDraft = { photos: string[]; content: string; hashtags: string[]; purchase: Purchase | null };

export type Reaction = "like" | "save";

/** 피드에서 고른 조건 */
export type FeedView = {
  /** similar: 견종이 같거나 몸무게가 비슷한 친구의 글만. 강아지가 있어야 한다. */
  who: "all" | "similar" | "saved";
  /** similar: 비슷한 친구의 글을 먼저, 그 안에서 최신순. 강아지가 있어야 한다. */
  sort: "latest" | "popular" | "similar";
  /** 찾는 말. 비어 있으면 모두 보여 준다. */
  query: string;
};

export type ConsultTopic = "vomiting" | "diarrhea" | "skin" | "food" | "vaccination";

/** 상담에 답할 수 있는 병원. 단골은 보호자마다 1곳이다. */
export type Vet = { placeId: string; name: string; phone: string | null; isRegular: boolean };

/** 상담으로 묻는 말. consultId는 화면이 만들고, 같은 번호로 다시 보내도 상담은 하나다. */
export type ConsultQuestion = { consultId: string; petId: string; topic: ConsultTopic | null; question: string };

/** sent: 보냄, taken: 수의사가 맡음, answered: 답변 도착, asked: 추가 질문을 보냄, done: 끝 */
export type ConsultStatus = "sent" | "taken" | "answered" | "asked" | "done";

/** 내 상담 */
export type Consult = {
  consultId: string;
  /** 물을 때의 강아지 정보 */
  pet: Pick<DogProfile, "name" | "birthDate" | "breed" | "weightKg"> & { allergies: string[] };
  topic: ConsultTopic | null;
  question: string;
  /** 참이면 병원 안내를 먼저 보여 주고, 수의사에게 보낼 수 없다. */
  isUrgent: boolean;
  aiAnswer: string;
  /** 보여 줄 검토한 자료. 비어 있으면 맞는 자료를 찾지 못했다. */
  aiSources: { sourceId: string; title: string; publisher: string; url: string; summary: string }[];
  /** 수의사에게 보내지 않았으면 null */
  status: ConsultStatus | null;
  sentAt: string | null;
  /** 보낼 때의 단골 병원 이름 */
  regularVetName: string | null;
  /** 다른 수의사도 맡을 수 있다. */
  isOpenToAll: boolean;
  vetName: string | null;
  vetAnswer: string | null;
  /** 추가 질문과 그 답변. 한 번만 할 수 있고, 첫 답변과 다른 수의사가 답할 수 있다. */
  followUp: string | null;
  followUpVetName: string | null;
  followUpAnswer: string | null;
};
