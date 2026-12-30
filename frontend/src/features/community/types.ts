/** 질문을 쓴 아이. 쓸 때의 값을 남긴다. */
export type PostPet = { petName: string; breed: string | null; weightKg: number | null };

export type Post = { topic: string; title: string; body: string; createdAt: string; isMine: boolean };

/** qna: 옷·용품 질문, care: 몸 관리 질문. 둘 다 보호자끼리 답한다. */
export type QuestionBoard = "qna" | "care";

export type Question = Post &
  PostPet & {
    questionId: string;
    board: QuestionBoard;
    answerCount: number;
    /** 목록에 보여 줄 답변 하나. 채택된 답변이 있으면 그 답변이다. */
    topAnswer: { body: string; isAccepted: boolean } | null;
  };

/** AI와 수의사에게 묻는 상담. 다른 보호자에게는 이름 없이 보여 준다. */
export type Consult = Post &
  Omit<PostPet, "petName"> & {
    consultId: string;
    /** 보호자가 공개를 고른 상담만 다른 보호자에게 보인다. */
    isPublic: boolean;
    /** 답변보다 병원 안내가 먼저인 상담 */
    isUrgent: boolean;
    aiAnswer: { body: string; source: string } | null;
    vetAnswer: { vetName: string; hospitalName: string; body: string } | null;
    /** 추가 질문은 한 번만 할 수 있다. */
    followUp: string | null;
  };

export type PostDraft = { topic: string; title: string; body: string };

export type CareRecord = { recordId: string; petId: string; kind: string; date: string };
