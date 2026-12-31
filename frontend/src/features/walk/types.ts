/** 다른 강아지를 만났을 때: 잘 어울림, 낯가림, 짖거나 달려듦, 모름 */
export type Greeting = "friendly" | "shy" | "reactive" | "unknown";
export type Pace = "slow" | "normal" | "fast";
export type WeightLimit = "any" | "upTo5" | "upTo10" | "over10";

/** 산책 성향. 모임을 열거나 신청하기 전에 한 번 받는다. */
export type Temper = {
  greeting: Greeting;
  /** 사람이나 강아지를 문 적 */
  bite: "no" | "yes" | "unknown";
  pace: Pace;
  /** 90은 1시간 넘게 */
  minutes: number;
};

/** 모임을 열 때 정하는 것 */
export type WalkPlan = {
  startsAt: string;
  /** 정확한 만남 위치 */
  place: string;
  pace: Pace;
  minutes: number;
  /** 모임장의 강아지를 포함한 마릿수 */
  capacity: number;
  weightLimit: WeightLimit;
  /** 입질 경험이 있거나 달려드는 강아지를 받는지 */
  allowsReactive: boolean;
};

/** 확정된 참가자에게만 보이는 다른 강아지 */
export type WalkMember = { name: string; imageUrl: string | null; greeting: Greeting; isHost: boolean };

export type Walk = Omit<WalkPlan, "place"> & {
  walkId: string;
  /** 내 역할. 참가하지 않았으면 null */
  role: "host" | "guest" | null;
  /** 내 강아지를 뺀 참가 강아지. 몸무게는 소수점을 버린 값이다. */
  dogs: { weightBandKg: number; greeting: Greeting }[];
  /** 정확한 위치, 이름과 사진, 공지. 확정되기 전에는 null */
  confirmed: { place: string; members: WalkMember[]; notice: string | null } | null;
};

export type WalkState = { temper: Temper | null; walks: Walk[] };
