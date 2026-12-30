import { breedName } from "@/entities/pet/breeds";
import type { Consult, Post, PostDraft, QuestionBoard } from "./types";

export const ALL = "모두";
export const TITLE_MAX = 60;
export const BODY_MAX = 500;

export const QUESTION_TOPICS: Record<QuestionBoard, string[]> = {
  qna: ["사이즈", "입히기", "세탁", "산책 용품", "기타"],
  care: ["털·피부", "발·발톱", "양치", "목욕", "체중", "기타"],
};
export const CONSULT_TOPICS = ["구토", "설사", "피부", "금지 음식", "예방접종", "기타"];
export const CARE_KINDS = ["미용", "예방접종", "병원"];

/** 고른 주제이면서 제목이나 내용에 찾는 말이 있는 글만 남긴다. */
export function filterPosts<T extends Post>(posts: T[], topic: string, query: string): T[] {
  const word = query.trim().toLowerCase();
  return posts.filter((post) => (topic === ALL || post.topic === topic) && `${post.title} ${post.body}`.toLowerCase().includes(word));
}

export const isWritten = ({ title, body }: PostDraft) =>
  title.trim() !== "" && body.trim() !== "" && title.length <= TITLE_MAX && body.length <= BODY_MAX;

/** 예: "말티즈 4.3kg". 모르는 값은 뺀다. */
export const petFacts = (pet: { breed: string | null; weightKg: number | null }) =>
  [breedName(pet.breed), pet.weightKg !== null && `${pet.weightKg}kg`].filter(Boolean).join(" ");

/** 예: "방금", "5분 전", "2시간 전", 하루가 지나면 "12월 5일" */
export function agoText(iso: string, now: Date): string {
  const at = new Date(iso);
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}시간 전`;
  return `${at.getMonth() + 1}월 ${at.getDate()}일`;
}

export type Tone = "done" | "wait" | "urgent";

/** 상담이 지금 어디까지 왔는지. 급한 상담은 답변이 있어도 병원 안내를 먼저 보여 준다. */
export function consultStatus({ isUrgent, aiAnswer, vetAnswer }: Consult): { label: string; tone: Tone } {
  if (isUrgent) return { label: "병원 안내", tone: "urgent" };
  if (vetAnswer) return { label: "수의사 답변", tone: "done" };
  return { label: aiAnswer ? "AI 답변" : "답변을 기다려요", tone: "wait" };
}

/** 내 상담과 공개를 고른 상담만 볼 수 있다. */
export const canSee = ({ isMine, isPublic }: Consult) => isMine || isPublic;
