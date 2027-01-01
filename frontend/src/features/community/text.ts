import { breedName } from "@/entities/pet/breeds";
import { withParticle } from "@/lib/particle";
import type { Consult, FeedView, PhotoPost, PostDraft, Purchase, Reaction } from "./types";

/** 신고 이유 길이. 백엔드 community와 같다. */
export const REASON_MAX = 200;

/** 글 길이와 사진 수. 백엔드 community와 같다. */
export const CONTENT_MAX = 500;
export const PHOTO_MAX = 5;

/** 새 글 쓰기 창이 열린 커뮤니티 홈 */
export const WRITE_PATH = "/community?write=photo";

/** 양옆이 상담으로 바뀐 커뮤니티 홈 */
export const consultPath = (consultId: string) => `/community?consult=${encodeURIComponent(consultId)}`;
export const CONSULT_PATH = consultPath("new");

export const HASHTAG_MAX = 10;
const HASHTAG_LENGTH = 20;

/** 쓴 말을 해시태그로 더한다. 띄어쓰기, 쉼표, #으로 나누고 글자와 숫자만 남긴다. 예: "#첫 산책!" → 첫, 산책 */
export function addHashtags(tags: string[], words: string): string[] {
  const added = words.split(/[\s,#]+/).map((word) => word.replace(/[^\p{L}\p{N}_]/gu, "").slice(0, HASHTAG_LENGTH)).filter(Boolean);
  return [...new Set([...tags, ...added])].slice(0, HASHTAG_MAX);
}

/** from번째를 빼서 to번째 자리에 넣는다. */
export function moveItem<T>(items: T[], from: number, to: number): T[] {
  return items.toSpliced(from, 1).toSpliced(to, 0, items[from]);
}

// 임시: 해시태그 추천을 프론트가 낱말로 고른다. AI 추천 API가 생기면 서버가 맡고 아래를 지운다.
const TAGS_BY_WORD = [["패딩", "겨울패딩"], ["우비", "비오는날"], ["조끼", "조끼코디"], ["하네스", "하네스"], ["산책", "산책룩"], ["여행", "댕댕이여행"], ["미용", "미용한날"], ["생일", "생일"]];

/** 글과 상품 이름, 견종에 맞는 해시태그를 아직 안 넣은 것만 3개까지 준다. */
export function suggestHashtags({ breed }: { breed: string | null }, content: string, purchase: Purchase | null, tags: string[]): string[] {
  const text = `${content} ${purchase?.name ?? ""}`;
  const matched = TAGS_BY_WORD.filter(([word]) => text.includes(word)).map(([, tag]) => tag);
  const breedTag = breed && breed !== "etc" ? breedName(breed)?.replace(/\s/g, "") : null;
  return [...matched, breedTag, "댕댕이일상", "오늘의옷"].filter((tag): tag is string => !!tag && !tags.includes(tag)).slice(0, 3);
}

export const ALL_POSTS: FeedView = { who: "all", sort: "latest", query: "" };

type Pet = { breed: string | null; weightKg: number | null };

/** 예: "말티즈 · 4.3kg". 모르는 값은 뺀다. */
export const petFacts = (pet: Pet) => [breedName(pet.breed), pet.weightKg !== null && `${pet.weightKg}kg`].filter(Boolean).join(" · ");

/** 배송이 끝난 상품만 태그할 수 있다. */
export const canTag = ({ status }: Purchase) => status === "delivered";

/** 올릴 수 없는 글이면 이유를, 괜찮으면 null을 준다. */
export function draftProblem({ photos, content, hashtags, purchase }: PostDraft): string | null {
  if (photos.length === 0) return "사진을 한 장 이상 골라 주세요.";
  if (photos.length > PHOTO_MAX) return `사진은 ${PHOTO_MAX}장까지 올릴 수 있어요.`;
  if (content.trim().length > CONTENT_MAX) return `글은 ${CONTENT_MAX}자까지 쓸 수 있어요.`;
  if (hashtags.length > HASHTAG_MAX) return `해시태그는 ${HASHTAG_MAX}개까지 넣을 수 있어요.`;
  return purchase && !canTag(purchase) ? "배송이 끝난 상품만 태그할 수 있어요." : null;
}

/** 홈에 보여 줄 진행 중인 상담. 답변이 온 상담이 먼저고, 없으면 답변을 기다리는 가장 최근 상담이다. */
export const activeConsult = (consults: Consult[]) => consults.find(({ status }) => status === "answered") ?? consults.find(({ status }) => status !== "done");

/** 우리 아이와 비슷한 점을 말로 바꾼다. 없으면 null이다. 예: "콩이와 견종이 같아요" */
export function similarReason(dog: { name: string } | null, { similarBy }: PhotoPost): string | null {
  if (!dog || similarBy.length === 0) return null;
  const me = withParticle(dog.name, "과", "와");
  if (similarBy.length === 2) return `${me} 견종이 같고 몸무게도 비슷해요`;
  return similarBy[0] === "breed" ? `${me} 견종이 같아요` : `${me} 몸무게가 비슷해요`;
}

/** 좋아요나 저장을 켜고 끈 글. 이미 그 상태면 그대로 둔다. */
export function react(post: PhotoPost, kind: Reaction, isOn: boolean): PhotoPost {
  if (kind === "save") return { ...post, isSaved: isOn };
  if (post.isLiked === isOn) return post;
  return { ...post, isLiked: isOn, likeCount: post.likeCount + (isOn ? 1 : -1) };
}
