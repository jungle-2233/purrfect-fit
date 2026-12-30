import type { Consult, Question } from "./types";

const HOUR = 60 * 60_000;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

export const exampleQuestions = (): Question[] => [
  {
    questionId: "q1", board: "qna", topic: "사이즈", title: "4kg 포메, 조끼는 S와 M 중에 뭐가 맞을까요?", body: "털이 많아서 가슴둘레 재기가 어려워요.",
    petName: "하루", breed: "pomeranian", weightKg: 4, createdAt: hoursAgo(3), isMine: false, answerCount: 5,
    topAnswer: { body: "털을 눌러서 재 보세요. 저희 아이는 S가 끼어서 M으로 바꿨어요.", isAccepted: true },
  },
  {
    questionId: "q2", board: "qna", topic: "입히기", title: "우비를 입으면 얼음이 돼요. 어떻게 적응시켰나요?", body: "집에서는 잘 있는데 입히기만 하면 안 걸어요.",
    petName: "두부", breed: "poodle", weightKg: 4.5, createdAt: hoursAgo(26), isMine: false, answerCount: 3,
    topAnswer: { body: "처음엔 1분만 입히고 바로 간식을 줬어요. 며칠 하니 잘 걸어요.", isAccepted: true },
  },
  {
    questionId: "q3", board: "qna", topic: "세탁", title: "니트 세탁은 어떻게 하세요?", body: "한 번 빨았더니 조금 줄어든 것 같아요.",
    petName: "망고", breed: "bichon", weightKg: 4.8, createdAt: hoursAgo(2), isMine: false, answerCount: 0, topAnswer: null,
  },
  {
    questionId: "q4", board: "care", topic: "발·발톱", title: "산책 뒤에 발은 어떻게 닦아 주세요?", body: "매번 씻기면 건조해질까 봐 걱정이에요.",
    petName: "두부", breed: "poodle", weightKg: 4.5, createdAt: hoursAgo(5), isMine: false, answerCount: 4,
    topAnswer: { body: "저는 젖은 수건으로 닦고, 발가락 사이까지 꼭 말려 줘요.", isAccepted: true },
  },
  {
    questionId: "q5", board: "care", topic: "양치", title: "양치를 너무 싫어하는데 어떻게 시작하셨어요?", body: "칫솔만 보면 도망가요.",
    petName: "망고", breed: "bichon", weightKg: 4.8, createdAt: hoursAgo(28), isMine: false, answerCount: 6,
    topAnswer: { body: "처음 일주일은 손가락에 거즈를 감아서 앞니만 닦았어요.", isAccepted: true },
  },
  {
    questionId: "q6", board: "care", topic: "목욕", title: "겨울에 목욕은 얼마나 자주 하세요?", body: "집이 건조해서 간격을 늘려야 할지 고민이에요.",
    petName: "하루", breed: "pomeranian", weightKg: 4, createdAt: hoursAgo(1), isMine: false, answerCount: 0, topAnswer: null,
  },
];

export const exampleConsults = (): Consult[] => [
  {
    consultId: "c1", topic: "피부", title: "옷을 입으면 목 주변을 자꾸 긁어요", body: "새 옷을 입힌 뒤부터 목 주변을 자꾸 긁어요. 털은 안 빠졌고 밥은 잘 먹어요. 옷이 안 맞는 걸까요?",
    breed: "maltese", weightKg: 4.3, createdAt: hoursAgo(7), isMine: true, isPublic: true, isUrgent: false, followUp: null,
    aiAnswer: { body: "옷의 소재나 솔기가 닿아서 긁을 수 있어요. 옷을 벗겼을 때도 긁는지 비교해 보세요.", source: "예시 출처" },
    vetAnswer: {
      vetName: "예시", hospitalName: "예시 동물병원",
      body: "우선 옷을 벗기고, 옷이 닿던 자리가 붉거나 부었는지 살펴봐 주세요.\n\n벗긴 뒤에도 계속 긁거나 피부가 붉어지면 가까운 동물병원에서 직접 진료를 받아 보세요.",
    },
  },
  {
    consultId: "c2", topic: "금지 음식", title: "산책하다 포도 한 알을 먹은 것 같아요", body: "조금 전 일이고 지금은 괜찮아 보여요.",
    breed: "poodle", weightKg: 4.5, createdAt: hoursAgo(4), isMine: false, isPublic: true, isUrgent: true, followUp: null,
    aiAnswer: { body: "포도는 강아지에게 위험할 수 있어요. 기다리지 말고 바로 동물병원에 연락하세요.", source: "예시 출처" }, vetAnswer: null,
  },
  {
    consultId: "c3", topic: "예방접종", title: "예방접종 날짜가 일주일 지났어요", body: "처음부터 다시 맞아야 하는지 궁금해요.",
    breed: "bichon", weightKg: 4.8, createdAt: hoursAgo(2), isMine: false, isPublic: true, isUrgent: false, followUp: null, aiAnswer: null, vetAnswer: null,
  },
];
