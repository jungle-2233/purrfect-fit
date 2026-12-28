import type { ProductSummary } from "@/entities/product/api";
import type { CatalogProduct, ProductCategory, ReviewInfo } from "@/entities/product/types";

export type { CatalogProduct, ProductCategory, ReviewInfo };


export type RecommendationBucket = "recommended" | "needs_check" | "excluded";

export interface ClothingRecommendation {
  productId: string;
  name: string;
  price: number;
  imageUrl: string;
  reasons: string[];
  conflictReasons: string[];
  needsCheckAction: string | null;
  size: {
    recommendedSizeId: string | null;
    availability: "available" | "sold_out" | "unlinked" | null;
  };
}

export interface ClothingTurnResponse {
  status: "evaluated" | "searched" | "clarification";
  petId: string;
  reply: string;
  conditions: string[];
  activeConditions: string[];
  nextAction: string | null;
  sessionId: string;
  catalogMatches: { items: ProductSummary[]; total: number } | null;
  result: {
    recommended: ClothingRecommendation[];
    needsCheck: ClothingRecommendation[];
    excluded: ClothingRecommendation[];
  } | null;
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

export interface ChatSession {
  sessionId: string;
  petId: string;
  messages: ChatMessage[];
  activeConditions: string[];
}

export type IntentKind =
  | "search"
  | "modify_condition"
  | "question_or_hypothetical"
  | "missing_info"
  | "ai_failure";

export type ConditionPriority = "required" | "preferred";

export type ConditionKind =
  | "category"
  | "budget"
  | "exclude_ingredient"
  | "dislike_fit"
  | "like_trait"
  | "situation";

export interface ActiveCondition {
  id: string;
  kind: ConditionKind;
  priority: ConditionPriority;
  label: string;
  value: string;
  sourceQuote?: string;
}

export type ProposalRisk = "preference" | "safety";
export type ProposalStatus = "pending_confirm" | "applied" | "cancelled";

export interface ProfileProposal {
  id: string;
  risk: ProposalRisk;
  status: ProposalStatus;
  kind: "exclude_ingredient" | "dislike_fit" | "like_trait";
  label: string;
  value: string;
  sourceQuote: string;
}

export interface EvaluatedProduct {
  product: CatalogProduct;
  bucket: RecommendationBucket;
  reasons: string[];
  conflictReasons: string[];
  isPinned: boolean;
  isSafetyConflict: boolean;
  isPreviousMismatch: boolean;
}

/** 오른쪽 칸에 보이는 화면: 추천 상품, 내 옷장, 채팅 결과 */
export type WorkspaceView = "recommend" | "closet" | "results";

/** 화면이 바뀌는 방법. slide: 버튼으로 바꿔 옆으로 밀기, unfold: 조건을 보내 추천 후보 상자가 펼쳐지며 보던 상품을 밀어내기 */
export type ViewArrival = "slide" | "unfold" | "replace";

export type ScenarioId =
  | "home"
  | "default"
  | "all_unknown"
  | "zero_results"
  | "low_review_sample"
  | "ai_failure";

export interface ScenarioDefinition {
  id: ScenarioId;
  label: string;
  description: string;
  initialConditions: ActiveCondition[];
}

export interface ParsedUtteranceResult {
  intent: IntentKind;
  replyMessage: string;
  extractedConditions: ActiveCondition[];
  proposedChanges: Array<{
    risk: ProposalRisk;
    kind: "exclude_ingredient" | "dislike_fit" | "like_trait";
    label: string;
    value: string;
    sourceQuote: string;
  }>;
  followUpQuestion?: string;
}

export interface RecommendationEvaluationResult {
  recommended: EvaluatedProduct[];
  needsCheck: EvaluatedProduct[];
  excluded: EvaluatedProduct[];
  pinnedItems: EvaluatedProduct[];
  previousMismatches: EvaluatedProduct[];
  blockedByConditionIds: string[];
}
