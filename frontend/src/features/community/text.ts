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
  const text = `${content} ${purchase?.product.name ?? ""}`;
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

// 임시: 비슷한 친구를 프론트가 판단한다. 글 API를 연결하면 서버가 판단하게 바꾸고 아래 두 함수를 지운다.
// 구간은 백엔드 reviews/summary.py의 WEIGHT_EDGES_KG와 같다. 후기 담당자(yeooonee)와 확인하기 전이다.
const WEIGHT_EDGES_KG = [2, 3, 4, 5.5, 7.5, 10, 15, 25];
const weightBand = (kg: number) => WEIGHT_EDGES_KG.filter((edge) => kg >= edge).length;
const isSimilarWeight = (a: number | null, b: number | null) => a !== null && b !== null && weightBand(a) === weightBand(b);
// 믹스와 기타끼리는 생김새가 달라 같은 견종으로 보지 않는다
const isSameBreed = (a: string | null, b: string | null) => a !== null && a === b && a !== "mix" && a !== "etc";

/** 견종이나 몸무게 가운데 하나라도 비슷하면 그 이유를, 아니면 null을 준다. 예: "콩이와 견종이 같아요" */
export function similarReason(dog: (Pet & { name: string }) | null, post: PhotoPost): string | null {
  if (!dog || post.isMine) return null;
  const hasBreed = isSameBreed(dog.breed, post.breed);
  const hasWeight = isSimilarWeight(dog.weightKg, post.weightKg);
  const me = withParticle(dog.name, "과", "와");
  if (hasBreed && hasWeight) return `${me} 견종이 같고 몸무게도 비슷해요`;
  if (hasBreed) return `${me} 견종이 같아요`;
  return hasWeight ? `${me} 몸무게가 비슷해요` : null;
}

// 임시: "산책 옷 입은 사진 보여줘"처럼 말해도 찾게, 찾는 데 쓰지 않는 말을 뺀다. 찾기 API가 생기면 서버가 맡는다.
const EXTRA_WORDS = new Set(["옷", "사진", "글", "입은", "입힌", "친구", "친구들", "강아지", "보여줘", "보여주세요", "찾아줘", "찾아주세요", "볼래", "보고", "싶어"]);

/** 찾는 말이 이름, 견종, 글, 해시태그, 상품 이름에 모두 들어 있는지 */
export function isFound(query: string, { petName, breed, content, hashtags, products }: PhotoPost): boolean {
  const words = query.toLowerCase().split(/[\s#]+/).filter(Boolean);
  const wanted = words.filter((word) => !EXTRA_WORDS.has(word));
  const text = [petName, breedName(breed), content, ...hashtags, ...products.map(({ name }) => name)].join(" ").toLowerCase();
  return (wanted.length > 0 ? wanted : words).every((word) => text.includes(word));
}

/** 고른 조건에 맞는 글을 차례대로 준다. posts는 최신순이다. */
export function pickPosts(posts: PhotoPost[], { who, sort, query }: FeedView, dog: (Pet & { name: string }) | null): PhotoPost[] {
  const picked = posts.filter((post) =>
    (who !== "saved" || post.isSaved) && (who !== "similar" || similarReason(dog, post) !== null) && isFound(query, post));
  return sort === "popular" ? picked.toSorted((a, b) => b.likeCount - a.likeCount) : picked;
}

/** 좋아요나 저장을 켜고 끈 글. 이미 그 상태면 그대로 둔다. */
export function react(post: PhotoPost, kind: Reaction, isOn: boolean): PhotoPost {
  if (kind === "save") return { ...post, isSaved: isOn };
  if (post.isLiked === isOn) return post;
  return { ...post, isLiked: isOn, likeCount: post.likeCount + (isOn ? 1 : -1) };
}
