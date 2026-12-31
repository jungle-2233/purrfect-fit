import { breedName } from "@/entities/pet/breeds";
import type { DogProfile } from "@/entities/pet/types";
import { ageOn, monthsOn, toDateString } from "@/lib/date";
import { exampleReply, exampleTopics } from "./consultExamples";
import type { AiReply, ConsultStatus, ConsultTopic } from "./types";

export const QUESTION_MAX = 300;

export const CONSULT_STEPS: { status: ConsultStatus; label: string }[] = [
  { status: "sent", label: "보냄" },
  { status: "taken", label: "수의사가 맡음" },
  { status: "answered", label: "답변 도착" },
  { status: "asked", label: "추가 질문" },
  { status: "done", label: "끝" },
];

/** 상담에 참고하는 강아지 정보. 모르는 값은 뺀다. 예: "3살 · 말티즈 · 4.5kg · 닭 알레르기" */
export function dogFacts({ birthDate, breed, weightKg, allergies }: DogProfile, today = toDateString(new Date())): string {
  const years = birthDate ? ageOn(birthDate, today) : 0;
  const age = birthDate && (years > 0 ? `${years}살` : `${monthsOn(birthDate, today)}개월`);
  const allergy = allergies.length > 0 && `${allergies.map(({ name }) => name).join(", ")} 알레르기`;
  return [age, breedName(breed), weightKg !== null && `${weightKg}kg`, allergy].filter(Boolean).join(" · ");
}

// 임시: 위험한 말을 프론트가 고른다. 수의사가 검토한 목록이 아니다. 상담 API가 생기면 서버의 응급 규칙과 AI가 판단하게 바꾸고 아래 함수를 모두 지운다.
const URGENT = /(^|\s)피(를|가|도)?\s|피똥|혈변|혈뇨|늘어[져지졌]|경련|발작|숨|의식|기절|쓰러|못 일어|(초콜릿|포도|양파|자일리톨).*(먹었|삼켰)/;

export const isUrgent = (text: string) => URGENT.test(text);

/** 말에 나온 상담 주제. 없으면 null */
export const topicOf = (text: string): ConsultTopic | null => exampleTopics.find(({ words }) => words.test(text))?.topic ?? null;

// 임시: 홈에서 쓴 말이 상담인지, 정보를 묻는지, 사진 찾기인지 프론트가 낱말로 나눈다. AI가 붙으면 서버가 맡는다.
export function intentOf(text: string): "consult" | "info" | "photo" {
  if (isUrgent(text)) return "consult";
  if (/사진|보여|찾아/.test(text)) return "photo";
  if (topicOf(text) || /아파|아픈|아프/.test(text)) return "consult";
  return /궁금|알려|방법|어떻게|언제|왜 |[?？]\s*$/.test(text) ? "info" : "photo";
}

/** 위험한 말을 가장 먼저 보고, 아는 주제가 아니면 모른다고 답한다. */
export function exampleAiReply(topic: ConsultTopic | null, question: string): AiReply {
  if (isUrgent(question)) return exampleReply("병원에 가는 동안 증상이 시작된 시각을 적어 두세요.", true);
  const known = topicOf(question) ?? topic;
  const found = exampleTopics.find((other) => other.topic === known);
  if (found) return exampleReply(found.answer);
  return { isUrgent: false, text: "제가 가진 자료로는 알 수 없어요. 수의사에게 물어보시는 게 좋아요.", source: null };
}
