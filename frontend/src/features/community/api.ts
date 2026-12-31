import type { DogProfile } from "@/entities/pet/types";
import { exampleConsults, examplePhotoPosts, examplePurchases } from "./examples";
import { canTag, draftProblem, pickPosts, react, REASON_MAX } from "./text";
import type { Consult, FeedView, PhotoPost, PostDraft, Purchase, Reaction } from "./types";

// shortcut: 예시 데이터로만 움직이고 새로고침하면 처음으로 돌아간다. 커뮤니티와 상담 API가 생기면 이 파일의 함수 안만 apiRequest로 바꾼다.
let photoPosts = examplePhotoPosts();
let consults = exampleConsults();

const wait = () => new Promise((resolve) => setTimeout(resolve, 300));

/** 조건에 맞는 글을 offset부터 limit개 가져온다. */
export async function fetchPosts(view: FeedView, dog: DogProfile | null, offset: number, limit: number): Promise<{ items: PhotoPost[]; hasMore: boolean }> {
  await wait();
  const picked = pickPosts(photoPosts, view, dog);
  return { items: picked.slice(offset, offset + limit), hasMore: picked.length > offset + limit };
}

export async function setReaction(postId: string, kind: Reaction, isOn: boolean): Promise<void> {
  await wait();
  photoPosts = photoPosts.map((post) => (post.postId === postId ? react(post, kind, isOn) : post));
}

/** 신고한 글은 신고한 보호자에게 바로 보이지 않는다. */
export async function reportPost(postId: string, reason: string): Promise<void> {
  await wait();
  if (reason.trim() === "" || reason.length > REASON_MAX) throw new Error("신고하지 못했어요.");
  photoPosts = photoPosts.filter((post) => post.postId !== postId);
}

/** 글에 태그할 수 있는 내 상품을 가져온다. */
export async function fetchTaggable(): Promise<Purchase[]> {
  await wait();
  return examplePurchases().filter(canTag);
}

/** 사진 글을 올린다. 이름, 견종, 몸무게는 지금 값을 글에 남긴다. */
export async function createPost(dog: DogProfile, draft: PostDraft): Promise<void> {
  await wait();
  const problem = draftProblem(draft);
  if (problem) throw new Error(problem);
  photoPosts = [{
    postId: crypto.randomUUID(),
    petName: dog.name, breed: dog.breed, weightKg: dog.weightKg,
    content: draft.content.trim() || null,
    imageUrls: draft.photos,
    hashtags: draft.hashtags,
    products: draft.purchase ? [draft.purchase.product] : [],
    likeCount: 0, isLiked: false, isSaved: false, isMine: true,
    createdAt: new Date().toISOString(),
  }, ...photoPosts];
}

/** 내가 올린 글을 최신순으로 가져온다. */
export async function fetchMyPosts(): Promise<PhotoPost[]> {
  await wait();
  return photoPosts.filter(({ isMine }) => isMine);
}

/** 내 글을 지운다. */
export async function deletePost(postId: string): Promise<void> {
  await wait();
  photoPosts = photoPosts.filter((post) => post.postId !== postId || !post.isMine);
}

/** 수의사에게 보낸 내 상담을 최신순으로 가져온다. */
export async function fetchMyConsults(): Promise<Consult[]> {
  return consults;
}

/** 단골 병원의 답을 기다리는 상담을 다른 수의사에게도 보낸다. */
export async function askEveryVet(consultId: string): Promise<Consult[]> {
  consults = consults.map((consult) => (consult.consultId === consultId ? { ...consult, sentTo: "everyone" } : consult));
  return consults;
}
