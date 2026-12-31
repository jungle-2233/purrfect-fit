import type { DogProfile } from "@/entities/pet/types";
import { examplePhotoPosts } from "./examplePhotos";
import { exampleConsults, exampleQuestions } from "./examples";
import { BODY_MAX, canSee, isSimilarWeight, isWritten, PHOTO_MAX, react, REASON_MAX } from "./text";
import type { CareRecord, Consult, PhotoPost, PostDraft, Question, QuestionBoard, Reaction } from "./types";

// shortcut: 예시 데이터로만 움직이고 새로고침하면 처음으로 돌아간다. 커뮤니티 API가 생기면 이 파일의 함수 안만 apiRequest로 바꾼다.
let questions = exampleQuestions();
let consults = exampleConsults();
let photoPosts = examplePhotoPosts();
let records: CareRecord[] = [];

const wait = () => new Promise((resolve) => setTimeout(resolve, 300));
const newPost = ({ topic, title, body }: PostDraft) => ({ topic, title: title.trim(), body: body.trim(), createdAt: new Date().toISOString(), isMine: true });

export async function fetchQuestions(board: QuestionBoard): Promise<Question[]> {
  await wait();
  return questions.filter((question) => question.board === board);
}

export async function addQuestion(board: QuestionBoard, draft: PostDraft, dog: DogProfile): Promise<Question[]> {
  if (!isWritten(draft)) throw new Error("질문을 올리지 못했어요.");
  const { name: petName, breed, weightKg } = dog;
  questions = [{ ...newPost(draft), questionId: crypto.randomUUID(), board, petName, breed, weightKg, answerCount: 0, topAnswer: null }, ...questions];
  return fetchQuestions(board);
}

export async function fetchConsults(): Promise<Consult[]> {
  await wait();
  return consults.filter(canSee);
}

export async function addConsult(draft: PostDraft, isPublic: boolean, dog: DogProfile): Promise<Consult[]> {
  if (!isWritten(draft)) throw new Error("상담을 올리지 못했어요.");
  const { breed, weightKg } = dog;
  consults = [{ ...newPost(draft), consultId: crypto.randomUUID(), breed, weightKg, isPublic, isUrgent: false, aiAnswer: null, vetAnswer: null, followUp: null }, ...consults];
  return fetchConsults();
}

/** 수의사가 답한 내 상담에 한 번만 더 묻는다. */
export async function addFollowUp(consultId: string, body: string): Promise<Consult[]> {
  const consult = consults.find((other) => other.consultId === consultId);
  const canAsk = consult?.isMine && consult.vetAnswer && consult.followUp === null;
  if (!canAsk || body.trim() === "" || body.length > BODY_MAX) throw new Error("추가 질문을 보내지 못했어요.");
  consults = consults.map((other) => (other === consult ? { ...other, followUp: body.trim() } : other));
  return fetchConsults();
}

export async function fetchCareRecords(petId: string): Promise<CareRecord[]> {
  await wait();
  return records.filter((record) => record.petId === petId).sort((a, b) => b.date.localeCompare(a.date));
}

export async function addCareRecord(petId: string, kind: string, date: string): Promise<CareRecord[]> {
  records = [...records, { recordId: crypto.randomUUID(), petId, kind, date }];
  return fetchCareRecords(petId);
}

/** 사진 글을 최신순으로 가져온다. 강아지가 있으면 몸무게가 비슷한 아이의 글을 앞에 둔다. */
export async function fetchPhotoPosts(dog: DogProfile | null): Promise<PhotoPost[]> {
  await wait();
  const seen = photoPosts.map((post) => ({ ...post, isSimilar: !post.isMine && isSimilarWeight(dog?.weightKg ?? null, post.weightKg) }));
  return [...seen.filter(({ isSimilar }) => isSimilar), ...seen.filter(({ isSimilar }) => !isSimilar)];
}

/** 사진 글을 올린다. 사진은 1장부터 5장까지다. */
export async function addPhotoPost(imageUrls: string[], content: string, dog: DogProfile): Promise<PhotoPost> {
  await wait();
  if (imageUrls.length === 0 || imageUrls.length > PHOTO_MAX || content.length > BODY_MAX) throw new Error("사진 글을 올리지 못했어요.");
  const { name: petName, breed, weightKg } = dog;
  const post: PhotoPost = {
    postId: crypto.randomUUID(), petName, breed, weightKg, content: content.trim() || null, imageUrls, products: [],
    likeCount: 0, isLiked: false, isSaved: false, isMine: true, isSimilar: false, createdAt: new Date().toISOString(),
  };
  photoPosts = [post, ...photoPosts];
  return post;
}

export async function setReaction(postId: string, kind: Reaction, isOn: boolean): Promise<void> {
  await wait();
  photoPosts = photoPosts.map((post) => (post.postId === postId ? react(post, kind, isOn) : post));
}

export async function deletePhotoPost(postId: string): Promise<void> {
  await wait();
  photoPosts = photoPosts.filter((post) => post.postId !== postId || !post.isMine);
}

/** 신고한 글은 신고한 보호자에게 바로 보이지 않는다. */
export async function reportPhotoPost(postId: string, reason: string): Promise<void> {
  await wait();
  if (reason.trim() === "" || reason.length > REASON_MAX) throw new Error("신고하지 못했어요.");
  photoPosts = photoPosts.filter((post) => post.postId !== postId);
}
