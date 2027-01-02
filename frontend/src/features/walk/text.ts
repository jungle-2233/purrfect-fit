import type { Greeting, MeetingSpot, Pace, Temper, Walk, WalkReportReason, WeightLimit } from "./types";

type Options<T> = { value: T; label: string }[];

export const GREETINGS: Options<Greeting> = [
  { value: "friendly", label: "잘 어울려요" },
  { value: "shy", label: "낯가려요" },
  { value: "reactive", label: "짖거나 달려들어요" },
  { value: "unknown", label: "모르겠어요" },
];
export const BITES: Options<Temper["walkBite"]> = [
  { value: "no", label: "없어요" },
  { value: "yes", label: "있어요" },
  { value: "unknown", label: "모르겠어요" },
];
export const PACES: Options<Pace> = [
  { value: "slow", label: "천천히" },
  { value: "normal", label: "보통" },
  { value: "fast", label: "활발하게" },
];
export const MINUTES: Options<number> = [
  { value: 20, label: "20분" },
  { value: 40, label: "40분" },
  { value: 60, label: "1시간" },
  { value: 90, label: "1시간 넘게" },
];
export const WEIGHT_LIMITS: Options<WeightLimit> = [
  { value: "any", label: "상관없어요" },
  { value: "up_to_5", label: "5kg까지" },
  { value: "up_to_10", label: "10kg까지" },
  { value: "from_10", label: "10kg 이상" },
];
export const MEETING_SPOTS: Options<MeetingSpot> = [
  { value: "visitor_center", label: "방문자센터 앞" },
  { value: "horse_statue", label: "군마상 앞" },
];

export const REPORT_REASONS: { code: WalkReportReason; label: string }[] = [
  { code: "danger", label: "강아지가 다치거나 위험했어요" },
  { code: "false_temper", label: "성향을 다르게 적었어요" },
  { code: "abuse", label: "욕설이나 비방" },
  { code: "sexual", label: "성적인 내용" },
  { code: "contact", label: "원하지 않는 연락처나 만남 요구" },
  { code: "spam", label: "광고나 사기" },
  { code: "other", label: "그 밖의 이유" },
];
export const reportReasonText = (reason: WalkReportReason) => REPORT_REASONS.find(({ code }) => code === reason)?.label ?? "그 밖의 이유";

export const labelOf = <T,>(options: Options<T>, value: T) => options.find((option) => option.value === value)?.label ?? "";
/** 예: "천천히 40분", "보통 속도로 20분" */
export const paceText = ({ pace, minutes }: { pace: Pace; minutes: number }) =>
  `${pace === "normal" ? "보통 속도로" : labelOf(PACES, pace)} ${labelOf(MINUTES, minutes)}`;

/** 예: "1월 2일 토" */
export function dayText(iso: string): string {
  const day = new Date(iso);
  return `${day.getMonth() + 1}월 ${day.getDate()}일 ${day.toLocaleDateString("ko-KR", { weekday: "short" })}`;
}
export const timeText = (iso: string) => new Date(iso).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
export const weekdayText = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { weekday: "long" });

export const seatsLeft = ({ capacity, dogs, role }: Pick<Walk, "capacity" | "dogs" | "role">) => capacity - dogs.length - (role ? 1 : 0);

const isInLimit = (limit: WeightLimit, weightKg: number) =>
  limit === "any" || (limit === "from_10" ? weightKg >= 10 : weightKg <= (limit === "up_to_5" ? 5 : 10));

type Conditions = Pick<Walk, "capacity" | "dogs" | "role" | "weightLimit" | "allowsReactive">;

/** 신청하거나 열 수 없는 까닭. 괜찮으면 null. 성향을 아직 모르면(null) 성향은 보지 않는다. */
export function blockReason(walk: Conditions, weightKg: number | null, temper: Temper | null): string | null {
  if (seatsLeft(walk) <= 0) return "자리가 다 찼어요.";
  if (walk.weightLimit !== "any" && weightKg === null) return "몸무게를 먼저 등록해 주세요.";
  if (weightKg !== null && !isInLimit(walk.weightLimit, weightKg)) return `${labelOf(WEIGHT_LIMITS, walk.weightLimit)}만 참가할 수 있어요.`;
  if (!walk.allowsReactive && (temper?.walkBite === "yes" || temper?.walkGreeting === "reactive")) return "입질 경험이 있거나 달려드는 강아지는 받지 않는 모임이에요.";
  return null;
}

const COUNTS = ["", "한", "두", "세", "네"];

const knownBands = (dogs: Walk["dogs"]) => dogs.flatMap(({ weightBandKg }) => (weightBandKg === null ? [] : [weightBandKg]));

/** 참가 강아지의 몸무게를 우리 아이와 견준 첫마디. 안전하다고 말하지 않고 사실만 적는다. */
export function matchText({ dogs }: Walk, weightKg: number | null): string {
  if (dogs.length === 0) return "아직 저 혼자예요.";
  const all = `${COUNTS[dogs.length]} 마리`;
  if (weightKg === null) return `${all}가 함께 걸어요.`;
  const gaps = knownBands(dogs).map((band) => band - Math.floor(weightKg));
  const similar = gaps.filter((gap) => Math.abs(gap) <= 2).length;
  if (similar === dogs.length) return dogs.length === 1 ? "저랑 체중이 비슷한 친구예요." : `${all} 모두 저랑 체중이 비슷해요.`;
  if (gaps.some((gap) => gap > 2)) return "저보다 큰 친구가 있어요.";
  if (similar > 0) return `${all} 중 ${COUNTS[similar]} 마리가 저랑 비슷해요.`;
  return gaps.length === dogs.length ? "저보다 작은 친구들이에요." : `${all}가 함께 걸어요.`;
}

/** 입질 경험은 서버가 알려 주지 않는다. 받는 모임이면 모두 잘 어울린다고 말하지 않고, 올 수 있다고만 적는다. */
export function greetingText({ dogs, allowsReactive }: Walk): string {
  const count = (greeting: Greeting) => dogs.filter((dog) => dog.walkGreeting === greeting).length;
  if (count("reactive") > 0) return "짖거나 달려드는 친구가 있어요.";
  if (allowsReactive) return "입질 경험이 있거나 달려드는 친구도 올 수 있어요.";
  if (count("shy") > 0) return `${COUNTS[count("shy")]} 마리는 낯을 가려서 천천히 인사할게요.`;
  return count("unknown") > 0 ? "다른 강아지를 만난 적이 적은 친구가 있어요." : "다른 강아지와 잘 어울리는 친구들이에요.";
}

/** 예: "3~5kg대", "7kg대 · 모름 1" */
export function weightRange({ dogs }: Walk): string {
  const bands = knownBands(dogs);
  if (bands.length === 0) return "모름";
  const unknown = bands.length < dogs.length ? ` · 모름 ${dogs.length - bands.length}` : "";
  const [low, high] = [Math.min(...bands), Math.max(...bands)];
  return `${low === high ? low : `${low}~${high}`}kg대${unknown}`;
}

/** 예: "잘 어울려요 2 · 낯가려요 1" */
export const greetingCounts = ({ dogs }: Walk) =>
  GREETINGS.map(({ value, label }) => ({ label, count: dogs.filter((dog) => dog.walkGreeting === value).length }))
    .filter(({ count }) => count > 0)
    .map(({ label, count }) => `${label} ${count}`)
    .join(" · ");

const HELLOS: Record<Greeting, string> = {
  friendly: "친구를 만나면 반가워요.",
  shy: "친구와는 천천히 친해져요.",
  reactive: "친구를 보면 흥분해요.",
  unknown: "친구를 만나 본 적이 적어요.",
};
export const temperText = (temper: Temper) => `${HELLOS[temper.walkGreeting]} ${paceText({ pace: temper.walkPace, minutes: temper.walkMinutes })} 걸어요.`;

/** 열 수 있는 마지막 날: 7일 뒤 */
export const LAST_DAY = 7;

/** 날짜 버튼. value는 오늘부터 며칠 뒤인지 */
export function dayOptions(now: Date): Options<number> {
  return Array.from({ length: LAST_DAY + 1 }, (_, value) => {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + value);
    return { value, label: value === 0 ? "오늘" : `${day.getDate()}일 ${day.toLocaleDateString("ko-KR", { weekday: "short" })}` };
  });
}

/** daysLater일 뒤의 time("14:00")을 날짜로 바꾼다. */
export function startOf(now: Date, daysLater: number, time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysLater, hour, minute).toISOString();
}

/** 지났거나 7일 뒤를 넘긴 시각이면 안내, 괜찮으면 null */
export function startError(startsAt: string, now: Date): string | null {
  if (new Date(startsAt) <= now) return "이미 지난 시간이에요. 다른 시간을 골라 주세요.";
  return new Date(startsAt) >= new Date(now.getFullYear(), now.getMonth(), now.getDate() + LAST_DAY + 1) ? "7일 뒤까지만 열 수 있어요." : null;
}
