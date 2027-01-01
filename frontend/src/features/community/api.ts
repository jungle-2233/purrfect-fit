import type { DogProfile } from "@/entities/pet/types";
import { apiRequest } from "@/lib/apiClient";
import { dataUrlToBlob } from "@/lib/photo";
import { EXAMPLE_VET, EXAMPLE_VET_ANSWER, exampleConsults, exampleVets } from "./consultExamples";
import { exampleAiReply, QUESTION_MAX } from "./consultText";
import { canTag } from "./text";
import type { AiReply, Consult, ConsultTopic, FeedView, PhotoPost, PostDraft, Purchase, Reaction, Vet } from "./types";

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

// shortcut: 상담은 예시 데이터로만 움직이고 새로고침하면 처음으로 돌아간다. 상담 API가 생기면 아래 함수 안만 apiRequest로 바꾼다.
let consults = exampleConsults();
let vets = exampleVets();

const wait = () => new Promise((resolve) => setTimeout(resolve, 300));

/** 수의사에게 보낸 내 상담을 최신순으로 가져온다. */
export async function fetchMyConsults(): Promise<Consult[]> {
  return consults;
}

/** 단골 병원의 답을 기다리는 상담을 다른 수의사에게도 보낸다. */
export async function askEveryVet(consultId: string): Promise<Consult[]> {
  return changeConsult(consultId, () => ({ sentTo: "everyone" }));
}

function changeConsult(consultId: string, change: (consult: Consult) => Partial<Consult>): Consult[] {
  consults = consults.map((consult) => (consult.consultId === consultId ? { ...consult, ...change(consult) } : consult));
  return consults;
}

function checkQuestion(question: string) {
  if (question.trim() === "" || question.length > QUESTION_MAX) throw new Error("질문을 보내지 못했어요.");
}

/** AI에게 먼저 묻는다. 주제는 고르지 않아도 된다. */
export async function askAi(topic: ConsultTopic | null, question: string): Promise<AiReply> {
  await wait();
  checkQuestion(question);
  return exampleAiReply(topic, question);
}

/** 단골로 고를 수 있는 병원을 가져온다. */
export async function fetchVets(): Promise<Vet[]> {
  await wait();
  return vets;
}

/** 수의사에게 상담을 보내고 상담 번호와 새 목록을 한 번에 받는다. 나눠 부르면 뒤만 실패했을 때 다시 눌러 같은 상담이 두 번 생긴다. 고른 병원은 단골이 되고, 단골이 없으면 바로 공용 목록에 올린다. */
export async function sendConsult(question: string, aiReply: AiReply, vetId: string | null, toEveryone: boolean): Promise<{ consultId: string; consults: Consult[] }> {
  await wait();
  checkQuestion(question);
  vets = vets.map((vet) => ({ ...vet, isRegular: vet.vetId === vetId }));
  const regularVet = vets.find(({ isRegular }) => isRegular)?.name ?? null;
  const consultId = crypto.randomUUID();
  consults = [{
    consultId, title: question.trim(), aiReply, regularVet,
    sentTo: regularVet && !toEveryone ? "regular" : "everyone",
    status: "sent", vetName: null, vetAnswer: null, followUp: null, followUpAnswer: null,
  }, ...consults];
  return { consultId, consults };
}

/** 답변을 받은 뒤 추가 질문을 한 번만 보낸다. */
export async function sendFollowUp(consultId: string, question: string): Promise<Consult[]> {
  await wait();
  checkQuestion(question);
  if (consults.find((consult) => consult.consultId === consultId)?.status !== "answered") throw new Error("추가 질문을 할 수 없는 상담이에요.");
  return changeConsult(consultId, () => ({ status: "asked", followUp: question.trim() }));
}

// 임시: 수의사 화면이 없어 미리 보기 버튼으로 수의사의 일을 대신한다. 상담 API를 연결하면 아래 함수와 ConsultProgress의 버튼을 지운다.
export async function playVet(consultId: string): Promise<Consult[]> {
  return changeConsult(consultId, ({ status }) => {
    if (status === "sent") return { status: "taken", vetName: EXAMPLE_VET };
    if (status === "taken") return { status: "answered", vetAnswer: EXAMPLE_VET_ANSWER };
    if (status === "asked") return { status: "done", followUpAnswer: "평소보다 적게 주고 상태를 지켜봐 주세요. 걱정되면 병원에 전화해 주세요." };
    return {};
  });
}
