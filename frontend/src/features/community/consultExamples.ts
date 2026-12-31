import type { AiReply, Consult, ConsultTopic, Vet } from "./types";

// 임시: 상담 API를 연결하기 전에 화면을 보려고 넣은 예시다. 담당자가 검토한 근거 자료는 아직 없다. API가 생기면 이 파일을 지운다.
const EXAMPLE_SOURCE = "예시 자료 (검토 전)";

type Example = { topic: ConsultTopic; words: RegExp; answer: string };

/** words는 이 주제로 보는 말이다. */
export const exampleTopics: Example[] = [
  { topic: "구토", words: /구토|토를|토해|토했|토하/, answer: "토한 횟수와 마지막으로 먹은 것을 적어 두세요. 계속 토하면 병원에 가세요." },
  { topic: "설사", words: /설사|묽/, answer: "변의 모양과 횟수, 새로 먹은 것을 적어 두세요. 계속되면 병원에 가세요." },
  { topic: "피부", words: /피부|긁|가려|핥/, answer: "자주 긁는 곳을 사진으로 남겨 두세요. 계속 긁거나 붉어지면 병원에 가세요." },
  { topic: "금지 음식", words: /먹었|먹어도|삼켰|삼킨/, answer: "무엇을 얼마나 먹었는지 적고 포장지를 챙겨 두세요. 바로 병원에 전화해 물어보세요." },
  { topic: "예방접종", words: /접종|백신/, answer: "지금까지 맞은 접종과 날짜를 적어 두세요. 다음 날짜는 병원에서 확인해 주세요." },
];

export const exampleReply = (text: string, isUrgent = false): AiReply => ({ isUrgent, text, source: EXAMPLE_SOURCE });

/** 전화번호는 쓰이지 않는 번호다. */
export const exampleVets = (): Vet[] => [
  { vetId: "example-vet-a", name: "예시 동물병원 A", phone: "02-000-0001", isRegular: true },
  { vetId: "example-vet-b", name: "예시 동물병원 B", phone: "02-000-0002", isRegular: false },
  { vetId: "example-vet-c", name: "예시 동물병원 C", phone: "02-000-0003", isRegular: false },
];

export const EXAMPLE_VET = "예시 수의사";
export const EXAMPLE_VET_ANSWER = "적어 두신 내용을 잘 봤어요. 오늘도 계속되면 병원에 와 주세요.";
const skinAnswer = exampleTopics[2].answer;

/** 답변을 기다리는 상담 하나와 답변이 온 상담 하나 */
export const exampleConsults = (): Consult[] => [
  {
    consultId: "example-paw", title: "산책 뒤에 발을 핥아요", aiReply: exampleReply(skinAnswer), sentTo: "regular", regularVet: "예시 동물병원 A",
    status: "sent", vetName: null, vetAnswer: null, followUp: null, followUpAnswer: null,
  },
  {
    consultId: "example-skin", title: "옷을 입으면 목 주변을 긁어요", aiReply: exampleReply(skinAnswer), sentTo: "regular", regularVet: "예시 동물병원 A",
    status: "answered", vetName: EXAMPLE_VET, vetAnswer: EXAMPLE_VET_ANSWER, followUp: null, followUpAnswer: null,
  },
];
