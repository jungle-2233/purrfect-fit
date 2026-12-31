/** 상대에게 보이는 강아지. 표시 이름, 이메일, 정확한 몸무게와 치수는 서버가 보내지 않는다. */
export type PenpalDog = {
  petId: string;
  name: string;
  breed: string | null; // 공통코드 BREED
  ageMonths: number | null;
  /** 몸무게에서 소수점을 버린 값. 4면 "4kg대" */
  weightBandKg: number | null;
  imageUrl: string | null;
  /** 지금 사진으로 만든 3D의 번호. 없으면 사진을 보여 준다 */
  customModelId: string | null;
};

/** 이 상대가 나온 까닭: 견종이 같다, 몸무게 차이가 2kg 이내다, 맞는 상대가 없어 전체에서 골랐다 */
export type DrawReason = "breed" | "weight" | "random";

/** 편지함의 한 줄. 상대가 끝낸 펜팔은 30일 동안 ended로 남고, 내가 끝낸 펜팔은 들어 있지 않다. */
export type PenpalThread = {
  penpalId: string;
  /** waiting은 첫 편지의 답장을 기다리는 중, active는 펜팔, ended는 끝난 펜팔. 끝난 까닭은 서버가 보내지 않는다 */
  status: "waiting" | "active" | "ended";
  /** 첫 편지를 내가 보냈는지 */
  isFirstMine: boolean;
  dog: PenpalDog;
  /** 첫 편지에 답장할 수 있는 마지막 시각 */
  replyDueAt: string;
  /** 끝난 펜팔의 편지를 볼 수 있는 마지막 시각. 끝나지 않았으면 null */
  viewableUntil: string | null;
  lastLetter: { letterId: string; isMine: boolean; isRead: boolean; createdAt: string };
};

export type PenpalLetter = {
  letterId: string;
  isMine: boolean;
  body: string;
  createdAt: string;
};

/** 보낼 편지. 번호를 화면이 만들어, 실패해서 다시 보내도 한 통만 저장된다. */
export type LetterDraft = Pick<PenpalLetter, "letterId" | "body">;

export type ReportReason = "abuse" | "sexual" | "contact" | "spam" | "other";

/** 신고 한 건. detail은 reason이 other일 때만 적고 나머지는 null이다. */
export type ReportDraft = { reason: ReportReason; detail: string | null };

export type PenpalState = {
  /** 개개팅에 참여하고 있는지 */
  isOn: boolean;
  /** 관리자가 이용을 정지했는지. true면 isOn은 언제나 false이고 하던 펜팔만 이어 갈 수 있다 */
  isSuspended: boolean;
  /** 지금 뽑힌 상대. 만날 상대가 없으면 null */
  drawn: { dog: PenpalDog; reason: DrawReason } | null;
  redrawsLeft: number;
  /** 첫 편지에 답장할 수 있는 시간. 도구 푸딩에서는 짧아진다. */
  replyLimitMinutes: number;
  /** 새 첫 편지를 다시 보낼 수 있는 시각. 지금 보낼 수 있으면 null */
  nextFirstLetterAt: string | null;
  /** 답장을 기다리는 편지, 펜팔, 받은 첫 편지, 상대가 끝낸 펜팔. 마지막 편지가 새것부터 */
  threads: PenpalThread[];
};

/** 관리자가 보는 신고 한 건. 회원 번호와 이메일은 서버가 보내지 않는다. */
export type ReportSummary = {
  reportId: string;
  status: ReportStatus;
  reason: ReportReason;
  detail: string | null;
  createdAt: string;
  /** 강아지를 지웠으면 null */
  reportedDogName: string | null;
  /** 지금까지 신고당한 횟수 */
  reportCount: number;
  /** 지금 이용이 정지돼 있는지 */
  isSuspended: boolean;
};

/** received는 확인 전, handled는 처리함 */
export type ReportStatus = "received" | "handled";

export type ReportPage = { items: ReportSummary[]; page: number; hasMore: boolean };

export type ReportDetail = ReportSummary & {
  reporterDogName: string | null;
  handledAt: string | null;
  /** 신고할 때까지 주고받은 편지. isReported는 신고당한 사람이 쓴 편지 */
  letters: { letterId: string; isReported: boolean; body: string; createdAt: string }[];
};
