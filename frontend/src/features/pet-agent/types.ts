import type { MockPetProfile } from "@/entities/pet/types";
import type { CatalogProduct, ProductCategory, ReviewInfo } from "@/entities/product/types";

export type { CatalogProduct, ProductCategory, ReviewInfo };


export type RecommendationBucket = "recommended" | "needs_check" | "excluded";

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
export type ProposalScope = "session_only" | "profile_save";
export type ProposalStatus = "pending_confirm" | "applied" | "cancelled";

export interface ProfileProposal {
  id: string;
  risk: ProposalRisk;
  scope: ProposalScope;
  status: ProposalStatus;
  kind: "exclude_ingredient" | "dislike_fit" | "like_trait";
  label: string;
  value: string;
  sourceQuote: string;
  beforePetSnapshot: MockPetProfile | null;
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
export type ViewArrival = "slide" | "unfold";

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
