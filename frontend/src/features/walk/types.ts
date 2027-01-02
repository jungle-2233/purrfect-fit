import type { ReportStatus } from "@/lib/adminReports";

/** 다른 강아지를 만났을 때: 잘 어울림, 낯가림, 짖거나 달려듦, 모름 */
export type Greeting = "friendly" | "shy" | "reactive" | "unknown";
export type Pace = "slow" | "normal" | "fast";
/** up_to는 이하, from은 이상 */
export type WeightLimit = "any" | "up_to_5" | "up_to_10" | "from_10";
/** 백엔드 schemas.py의 MeetingSpot과 함께 고친다. */
export type MeetingSpot = "visitor_center" | "horse_statue";

/** 산책 성향. 모임을 열거나 신청하기 전에 한 번 받는다. */
export type Temper = {
  walkGreeting: Greeting;
  /** 사람이나 강아지를 문 적 */
  walkBite: "no" | "yes" | "unknown";
  walkPace: Pace;
  /** 90은 1시간 넘게 */
  walkMinutes: number;
};

/** 모임을 열 때 정하는 것 */
export type WalkPlan = {
  startsAt: string;
  /** 정확한 만남 위치 */
  meetingSpot: MeetingSpot;
  pace: Pace;
  minutes: number;
  /** 모임장의 강아지를 포함한 마릿수 */
  capacity: number;
  weightLimit: WeightLimit;
  /** 입질 경험이 있거나 달려드는 강아지를 받는지 */
  allowsReactive: boolean;
};

/** 참가 강아지. 몸무게는 소수점을 버린 값이고, 등록하지 않았으면 null */
export type WalkDog = { weightBandKg: number | null; walkGreeting: Greeting };

/** 차단하고 신고할 수 있는 다른 참가자 */
export type WalkFriend = {
  /** 들판의 실시간 연결에서도 누구인지 알아볼 때 쓴다. */
  memberId: string;
  name: string;
  imageUrl: string | null;
  /** 내가 차단했는지. 상대가 나를 차단한 것은 알 수 없다. */
  isBlocked: boolean;
  /** 이 모임에서 내가 신고했는지 */
  isReported: boolean;
};

/** 확정된 참가자에게만 보이는 다른 강아지 */
export type WalkMember = WalkFriend & WalkDog & {
  isHost: boolean;
  /** 사진으로 만든 3D의 번호. 없거나 끝난 모임이면 null */
  customModelId: string | null;
};

export type WalkReportReason = "abuse" | "sexual" | "contact" | "spam" | "danger" | "false_temper" | "other";

export type WalkNotice = { noticeId: string; body: string; createdAt: string };

export type Walk = Omit<WalkPlan, "meetingSpot"> & {
  walkId: string;
  /** 끝났거나 취소된 모임은 확정됐던 사람에게만 30일 동안 온다. */
  status: "open" | "ended" | "cancelled";
  /** 내 역할. 참가하지 않았으면 null */
  role: "host" | "guest" | null;
  /** 내 강아지를 뺀 참가 강아지 */
  dogs: WalkDog[];
  /** 정확한 위치, 이름과 사진, 함께 있다가 참가를 취소한 친구, 모임장 공지(새것부터). 확정되기 전에는 null */
  confirmed: { meetingSpot: MeetingSpot; members: WalkMember[]; leftMembers: WalkFriend[]; notices: WalkNotice[] } | null;
};

/** 내가 참가하기로 확정된 모임 */
export type ConfirmedWalk = Walk & { confirmed: NonNullable<Walk["confirmed"]> };

/** 내가 참가를 취소한 모임. 나와 함께 확정됐던 친구만 30일 동안 온다. */
export type LeftWalk = { walkId: string; startsAt: string; friends: WalkFriend[] };

/** 지난 산책에 보이는 모임: 끝났거나, 모임장이 취소했거나, 내가 참가를 취소한(left) 모임 */
export type PastWalk = Pick<Walk, "walkId" | "startsAt" | "role"> & {
  status: Walk["status"] | "left";
  confirmed: { members: (WalkFriend & { isHost?: boolean })[]; leftMembers: WalkFriend[] };
};

export type WalkState = { temper: Temper | null; walks: Walk[]; leftWalks: LeftWalk[] };

/** 관리자가 보는 신고 한 줄. 회원 번호와 이메일은 서버가 보내지 않는다. */
export type WalkReportSummary = {
  reportId: string;
  status: ReportStatus;
  reason: WalkReportReason;
  detail: string | null;
  createdAt: string;
  /** 신고할 때의 이름 */
  reportedDogName: string;
  /** 지금까지 산책 모임에서 신고당한 횟수 */
  reportCount: number;
};

/** 모임과 성향은 모두 신고할 때 복사해 둔 것이다. */
export type WalkReportDetail = WalkReportSummary & Pick<WalkPlan, "startsAt" | "meetingSpot"> & {
  /** 강아지를 지웠으면 null */
  reporterDogName: string | null;
  handledAt: string | null;
  /** 모임장이 보낸 공지. 먼저 보낸 것부터 */
  notices: Omit<WalkNotice, "noticeId">[];
  isReportedHost: boolean;
  walkGreeting: Greeting | null;
  walkBite: Temper["walkBite"] | null;
};
