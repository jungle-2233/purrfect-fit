import type { ConversationNotice } from "./hooks/useRecommendationWorkspace";
import type { ActiveCondition, ProductCategory, ProfileProposal, ProposalScope, ScenarioId } from "./types";

/** 상품 페이지에 갔다가 뒤로 왔을 때 되살릴 화면 상태 */
export interface WorkspaceSnapshot {
  scenarioId: ScenarioId;
  isClosetOpen: boolean;
  categoryTab: ProductCategory;
  closetCategoryTab: ProductCategory;
  activeConditions: ActiveCondition[];
  pinnedIds: string[];
  previousRecommendedIds: string[];
  dismissedMismatchIds: string[];
  proposals: ProfileProposal[];
  lastNotice: ConversationNotice | null;
  inputText: string;
  selectedScope: ProposalScope;
}

export interface SavedVisit {
  /** 브라우저 방문 기록 한 칸마다 다른 번호 */
  id: string;
  /** 로그인한 사람과 고른 강아지. 달라지면 되살리지 않는다. */
  owner: string;
  snapshot: WorkspaceSnapshot;
  /** 상품 칸과 페이지의 스크롤 위치(px) */
  scroll: { pane: number; page: number };
}

type Check = (value: unknown) => boolean;

const isString: Check = (value) => typeof value === "string";
const isBoolean: Check = (value) => typeof value === "boolean";
const isPosition: Check = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;
const oneOf = (...options: string[]): Check => (value) => options.includes(value as string);
const listOf = (check: Check): Check => (value) => Array.isArray(value) && value.every(check);
const optional = (check: Check): Check => (value) => value === undefined || check(value);
const nullable = (check: Check): Check => (value) => value === null || check(value);
const shape = (fields: Record<string, Check>): Check => (value) =>
  typeof value === "object" &&
  value !== null &&
  Object.entries(fields).every(([key, check]) => check((value as Record<string, unknown>)[key]));

const isCategory = oneOf("all", "clothes", "harness", "food", "snack", "gear");
const isScope = oneOf("session_only", "profile_save");
const isNumberOrNull = nullable((value) => typeof value === "number");

const isPet = shape({
  petId: isString,
  name: isString,
  breed: isString,
  ageYears: isPosition,
  weightKg: isPosition,
  chestCm: isNumberOrNull,
  backLengthCm: isNumberOrNull,
  confirmedAllergens: listOf(isString),
  preferences: listOf(isString),
  missingMeasurements: listOf(isString),
});

const isVisit = shape({
  id: isString,
  owner: isString,
  scroll: shape({ pane: isPosition, page: isPosition }),
  snapshot: shape({
    scenarioId: oneOf("home", "default", "all_unknown", "zero_results", "low_review_sample", "ai_failure"),
    isClosetOpen: isBoolean,
    categoryTab: isCategory,
    closetCategoryTab: isCategory,
    activeConditions: listOf(
      shape({
        id: isString,
        kind: oneOf("category", "budget", "exclude_ingredient", "dislike_fit", "like_trait", "situation"),
        priority: oneOf("required", "preferred"),
        label: isString,
        value: isString,
        sourceQuote: optional(isString),
      }),
    ),
    pinnedIds: listOf(isString),
    previousRecommendedIds: listOf(isString),
    dismissedMismatchIds: listOf(isString),
    proposals: listOf(
      shape({
        id: isString,
        risk: oneOf("preference", "safety"),
        scope: isScope,
        status: oneOf("pending_confirm", "applied", "cancelled"),
        kind: oneOf("exclude_ingredient", "dislike_fit", "like_trait"),
        label: isString,
        value: isString,
        sourceQuote: isString,
        beforePetSnapshot: nullable(isPet),
      }),
    ),
    lastNotice: nullable(
      shape({
        intent: oneOf("search", "modify_condition", "question_or_hypothetical", "missing_info", "ai_failure"),
        userText: isString,
        replyMessage: isString,
        followUpQuestion: optional(isString),
      }),
    ),
    inputText: isString,
    selectedScope: isScope,
  }),
});

/** 저장된 글자를 읽는다. 깨졌거나 형식이 다른 것은 버린다. */
export function parseVisits(raw: string | null): SavedVisit[] {
  if (!raw) return [];
  try {
    const saved: unknown = JSON.parse(raw);
    return Array.isArray(saved) ? saved.filter((visit): visit is SavedVisit => isVisit(visit)) : [];
  } catch {
    return [];
  }
}

const MAX_VISITS = 5;

/** 같은 방문은 바꾸고, 새 방문은 앞에 더한다. 오래된 방문은 버린다. */
export function putVisit(visits: SavedVisit[], visit: SavedVisit): SavedVisit[] {
  return [visit, ...visits.filter(({ id }) => id !== visit.id)].slice(0, MAX_VISITS);
}
