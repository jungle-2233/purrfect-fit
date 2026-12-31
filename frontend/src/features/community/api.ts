import type { DogProfile } from "@/entities/pet/types";
import { EXAMPLE_VET, EXAMPLE_VET_ANSWER, exampleConsults, exampleVets } from "./consultExamples";
import { exampleAiReply, QUESTION_MAX } from "./consultText";
import { examplePhotoPosts, examplePurchases } from "./examples";
import { canTag, draftProblem, pickPosts, react, REASON_MAX } from "./text";
import type { AiReply, Consult, ConsultTopic, FeedView, PhotoPost, PostDraft, Purchase, Reaction, Vet } from "./types";

// shortcut: 예시 데이터로만 움직이고 새로고침하면 처음으로 돌아간다. 커뮤니티와 상담 API가 생기면 이 파일의 함수 안만 apiRequest로 바꾼다.
let photoPosts = examplePhotoPosts();
let consults = exampleConsults();
let vets = exampleVets();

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

/**
 * 사진 속 옷을 내가 산 상품과 비교해 찾는다. 못 찾으면 null이다.
 * 임시 프론트 결과: 사진을 보지 않고 태그할 수 있는 첫 상품을 준다. AI 인식 API가 생기면 바꾼다.
 */
export async function recognizeProduct(photos: string[]): Promise<Purchase | null> {
  const purchases = await fetchTaggable();
  return photos.length > 0 ? purchases[0] ?? null : null;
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
