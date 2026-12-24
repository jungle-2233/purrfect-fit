import type { MockPetProfile } from "@/features/auth/types";

export type ProductCategory = "all" | "clothes" | "harness" | "food" | "snack" | "gear";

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

export interface ReviewInfo {
  sampleCount: number;
  summary: string | null;
  sourceReviewIds: string[];
}

export interface CatalogProduct {
  productId: string;
  name: string;
  brand: string;
  category: Exclude<ProductCategory, "all">;
  price: number | null;
  sizeVerdict: "fit" | "ambiguous" | "unfit" | "unknown";
  recommendedSizeLabel: string | null;
  sizeReason: string;
  missingParts: string[];
  ingredients: string[];
  unknownIngredients: string[];
  tags: string[];
  alreadyPurchased: boolean;
  purchasedLabel?: string;
  review: ReviewInfo;
  imageUrl: string;
  imageFit: "cover" | "contain";
  actionLabel: "입혀보기" | "먹여보기" | "신겨보기" | "자세히 보기";
  showOnHome: boolean;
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
