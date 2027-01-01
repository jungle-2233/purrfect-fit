export type ConsultPet = {
  name: string;
  breed: string | null;
  birthDate: string | null;
  isBirthDateEstimated: boolean;
  weightKg: number | null;
  allergyStatus: "unknown" | "none" | "has";
  allergies: string[];
};

/** 병원이 보는 상담 하나. 보호자의 이름과 이메일은 서버가 보내지 않는다. */
export type VetConsult = {
  consultId: string;
  /** 물을 때의 강아지 정보 */
  pet: ConsultPet;
  topic: "vomiting" | "diarrhea" | "skin" | "food" | "vaccination" | null;
  question: string;
  aiAnswer: string;
  aiSources: { sourceId: string; title: string; url: string }[];
  status: "sent" | "taken" | "answered" | "asked" | "done";
  sentAt: string;
  vetName: string | null;
  vetAnswer: string | null;
  followUp: string | null;
  followUpVetName: string | null;
  followUpAnswer: string | null;
  /** 지금 우리 병원이 맡고 있다 */
  isMine: boolean;
  /** 우리 병원이 답할 기한. 답할 것이 없으면 null */
  answerBy: string | null;
  isFromRegular: boolean;
};

/** open은 맡을 수 있는 상담, mine은 우리 병원이 맡았거나 답한 상담 */
export type VetConsults = { open: VetConsult[]; mine: VetConsult[] };
