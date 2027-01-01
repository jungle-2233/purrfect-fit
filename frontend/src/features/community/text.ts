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

/** 찾는 말마다 find를 하나씩 붙인 주소. 찾는 말이 없으면 커뮤니티 홈이다. */
export function findPath(finds: string[], isWriting = false): string {
  const query = new URLSearchParams([...finds.map((find) => ["find", find]), ...(isWriting ? [["write", "photo"]] : [])]);
  return query.size > 0 ? `/community?${query}` : "/community";
}

/** 찾는 말을 모두 이은 길이. 백엔드 community와 같다. */
export const QUERY_MAX = 100;

const ASKING = new Set("사진 글 입은 입힌 친구 친구들 보여줘 보여주세요 찾아줘 찾아주세요 볼래 보고 싶어".split(" "));

/** 말에서 찾을 것만 남긴다. 예: "산책 옷 입은 사진 보여줘" → "산책 옷", "우비만 보여줘" → "우비" */
export function findLabel(text: string): string {
  const words = text.split(/\s+/).map((word) => (word.length > 2 ? word.replace(/만$/, "") : word)).filter((word) => word && !ASKING.has(word));
  return words.join(" ") || text.trim();
}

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

/** 처음에 보여 줄 조건 */
export const FIRST_VIEW: FeedView = { who: "all", sort: "latest", query: "" };

/** 고른 탭과 순서, 주소의 찾는 말로 실제로 볼 조건을 만든다. 찾을 때는 저장한 사진만이 아니라 모든 글에서 찾는다. */
export const feedView = ({ who, sort }: Omit<FeedView, "query">, query: string): FeedView => ({ who: query && who === "saved" ? "all" : who, sort, query });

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

/** 사진 위에 적을 비슷한 점. 비슷한지는 서버가 정하고 여기서는 말로만 바꾼다. 예: ["같은 말티즈", "0.3kg 차이"] */
export function similarReasons(dog: Pet | null, { similarBy, breed, weightKg }: Pick<PhotoPost, "similarBy" | "breed" | "weightKg">): string[] {
  if (!dog) return [];
  const reasons: string[] = [];
  if (similarBy.includes("breed")) reasons.push(`같은 ${breedName(breed)}`);
  if (similarBy.includes("weight") && dog.weightKg !== null && weightKg !== null) {
    const gap = Math.round(Math.abs(dog.weightKg - weightKg) * 10) / 10;
    reasons.push(gap === 0 ? "몸무게가 같아요" : `${gap}kg 차이`);
  }
  return reasons;
}

/** 강아지 말풍선에 적을 소식. post가 있으면 그 글을 보여 주고, 없으면 첫 사진을 권한다. */
export function todayNews(dogName: string, friends: PhotoPost[], purchases: Purchase[]): { title: string; detail?: string; post?: PhotoPost } {
  const me = withParticle(dogName, "이랑", "랑");
  const bought = new Set(purchases.map(({ productId }) => productId));
  for (const post of friends) {
    const same = post.products.find(({ productId }) => bought.has(productId));
    if (same) return { title: `${withParticle(post.petName, "이", "가")} ${me} 같은\n상품을 골랐어요`, detail: same.name, post };
  }
  const post = friends[0];
  if (!post) return { title: `${dogName}의 첫 사진을\n올려 볼까요?` };
  return { title: post.similarBy.length > 0 ? `${me} 닮은 ${post.petName}의\n사진이 올라왔어요` : `${post.petName}의 사진이\n올라왔어요`, post };
}

/** 좋아요나 저장을 켜고 끈 글. 이미 그 상태면 그대로 둔다. */
export function react(post: PhotoPost, kind: Reaction, isOn: boolean): PhotoPost {
  if (kind === "save") return { ...post, isSaved: isOn };
  if (post.isLiked === isOn) return post;
  return { ...post, isLiked: isOn, likeCount: post.likeCount + (isOn ? 1 : -1) };
}
