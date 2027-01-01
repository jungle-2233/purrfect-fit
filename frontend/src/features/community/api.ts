import type { DogProfile } from "@/entities/pet/types";
import { ApiError, apiRequest } from "@/lib/apiClient";
import { dataUrlToBlob } from "@/lib/photo";
import { canTag } from "./text";
import type { Consult, ConsultQuestion, FeedView, PhotoPost, PostDraft, Purchase, Reaction, Vet } from "./types";

const POSTS = "/api/community/posts";
const PAGE_MAX = 50; // 서버가 한 번에 주는 글 수

type Posts = { items: PhotoPost[]; hasMore: boolean };

/** offset부터 limit개를 50개씩 나눠 가져온다. */
async function fetchPages(path: string, values: Record<string, string>, offset: number, limit: number): Promise<Posts> {
  const items: PhotoPost[] = [];
  let hasMore = true;
  while (hasMore && items.length < limit) {
    const query = new URLSearchParams({ ...values, offset: `${offset + items.length}`, limit: `${Math.min(PAGE_MAX, limit - items.length)}` });
    const page = await apiRequest<{ posts: PhotoPost[]; hasMore: boolean }>(`${path}?${query}`, { cache: "no-store" });
    items.push(...page.posts);
    hasMore = page.hasMore && page.posts.length > 0;
  }
  return { items, hasMore };
}

/** 조건에 맞는 글을 offset부터 limit개 가져온다. dog를 주면 우리 아이와 비슷한 점도 함께 온다. */
export const fetchPosts = (view: FeedView, dog: DogProfile | null, offset: number, limit: number): Promise<Posts> =>
  fetchPages(POSTS, { ...view, ...(dog && { petId: dog.petId }) }, offset, limit);

/** 내가 올린 글을 최신순으로 모두 가져온다. */
export const fetchMyPosts = async (): Promise<PhotoPost[]> => (await fetchPages(`${POSTS}/me`, {}, 0, Infinity)).items;

export const setReaction = (postId: string, kind: Reaction, isOn: boolean) =>
  apiRequest<void>(`${POSTS}/${postId}/reactions/${kind}`, { method: isOn ? "PUT" : "DELETE" });

/** 신고한 글은 신고한 보호자에게 바로 보이지 않는다. */
export const reportPost = (postId: string, reason: string) =>
  apiRequest<void>(`${POSTS}/${postId}/report`, { method: "POST", body: { reason } });

/** 글에 태그할 수 있는 내 상품을 가져온다. */
export const fetchTaggable = async (): Promise<Purchase[]> =>
  (await apiRequest<Purchase[]>("/api/orders/me", { cache: "no-store" })).filter(canTag);

/** 배송이 끝난 내 상품과, 그 상품으로 사진을 올렸는지. 첫 화면마다 부르므로 내 글은 최근 것만 한 번에 본다. */
export async function fetchMyShelf(): Promise<(Purchase & { isPosted: boolean })[]> {
  const [purchases, posts] = await Promise.all([fetchTaggable(), fetchPages(`${POSTS}/me`, {}, 0, PAGE_MAX)]);
  const posted = new Set(posts.items.flatMap(({ products }) => products.map(({ productId }) => productId)));
  return purchases.map((purchase) => ({ ...purchase, isPosted: posted.has(purchase.productId) }));
}

/** 사진 속 상품을 내가 산 상품에서 AI로 찾는다. 못 찾으면 null이다. */
export async function recognizeProduct(photo: string): Promise<Purchase | null> {
  const body = new FormData();
  body.append("file", dataUrlToBlob(photo), "photo.jpg");
  const { orderItemId } = await apiRequest<{ orderItemId: string | null }>(`${POSTS}/find-product`, { method: "POST", body });
  if (!orderItemId) return null;
  return (await fetchTaggable()).find((purchase) => purchase.orderItemId === orderItemId) ?? null;
}

/** 사진 글을 올린다. 같은 postId로 다시 보내면 한 번만 올라간다. */
export function createPost(postId: string, petId: string, { photos, content, hashtags, purchase }: PostDraft) {
  const body = new FormData();
  body.append("postId", postId);
  body.append("petId", petId);
  body.append("content", content);
  for (const tag of hashtags) body.append("hashtags", tag);
  if (purchase) body.append("orderItemIds", purchase.orderItemId);
  for (const photo of photos) body.append("files", dataUrlToBlob(photo), "photo.jpg");
  return apiRequest<PhotoPost>(POSTS, { method: "POST", body });
}

/** 내 글을 지운다. */
export const deletePost = (postId: string) => apiRequest<void>(`${POSTS}/${postId}`, { method: "DELETE" });

const CONSULTS = "/api/consults";
const changeConsult = (consultId: string, action: string, body?: unknown) => apiRequest<Consult>(`${CONSULTS}/${encodeURIComponent(consultId)}/${action}`, { method: "POST", body });

/** 수의사에게 보낸 내 상담을 최신순으로 가져온다. */
export const fetchMyConsults = () => apiRequest<Consult[]>(CONSULTS, { cache: "no-store" });

/** 상담에 답할 수 있는 병원을 가져온다. */
export const fetchVets = () => apiRequest<Vet[]>(`${CONSULTS}/vets`, { cache: "no-store" });

/** 수의사에게 보내기 전에 검토한 자료로 먼저 답을 받는다. */
export const askAi = (question: ConsultQuestion) => apiRequest<Consult>(CONSULTS, { method: "POST", body: question });

// 아래 세 요청은 다시 보내도 결과가 같아서, 중간에 실패하면 처음부터 다시 누르면 된다.

/** 수의사에게 보내고 새 목록을 받는다. 단골 병원이 있으면 서버가 단골에 먼저 보낸다. */
export async function sendConsult(question: ConsultQuestion, toEveryone: boolean): Promise<Consult[]> {
  try {
    await changeConsult(question.consultId, "send");
  } catch (error) {
    // 보내지 않은 상담은 마지막 1개만 남아서, 다른 탭에서 새로 물으면 지워진다. 같은 내용으로 다시 만들어 보낸다
    if (!(error instanceof ApiError && error.status === 404)) throw error;
    await askAi(question);
    await changeConsult(question.consultId, "send");
  }
  return toEveryone ? askEveryVet(question.consultId) : fetchMyConsults();
}

/** 단골 병원의 답을 기다리는 상담을 다른 수의사에게도 보낸다. */
export async function askEveryVet(consultId: string): Promise<Consult[]> {
  await changeConsult(consultId, "open");
  return fetchMyConsults();
}

/** 답변을 받은 뒤 추가 질문을 한 번만 보낸다. */
export async function sendFollowUp(consultId: string, question: string): Promise<Consult[]> {
  await changeConsult(consultId, "follow-up", { question });
  return fetchMyConsults();
}
