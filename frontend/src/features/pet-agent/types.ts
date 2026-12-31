import type { DogProfile } from "@/entities/pet/types";
import type { CatalogProduct, ProductCategory, ReviewInfo } from "@/entities/product/types";
import type { ProductSizeVerdict } from "@/entities/product/sizeVerdict";

export type { CatalogProduct, ProductCategory, ReviewInfo };


/** 콩이 화면을 처음 열었을 때의 추천 상품 (GET /api/pet-agent/products) */
export interface FirstProduct {
  productId: string;
  name: string;
  brand: string;
  tab: Exclude<ProductCategory, "all">;
  price: number;
  imageUrl: string;
  isShoes: boolean;
  /** 사기 전에 확인할 것. 예: "상품 사이즈표가 아직 없어요" */
  check: string | null;
  /** 넣으면 사이즈를 판정할 수 있는 아이 치수. 예: ["back_cm"] */
  missingDogParts: string[];
}

/** 추천 상품과 내 옷장의 카드 한 장에 보이는 것 */
export type HomeProduct = Pick<
  CatalogProduct, "productId" | "name" | "brand" | "category" | "price" | "imageUrl" | "imageFit" | "actionLabel"
> & { check?: string | null; missingDogParts?: string[] };

export type RecommendationBucket = "recommended" | "needs_check" | "excluded";

export interface ShoppingProduct {
  productId: string;
  category: string;
  name: string;
  price: number;
  imageUrl: string;
  isSoldOut: boolean;
  matchedLikes: string[];
  verifiedFeedingPurpose?: "training_treat" | null;
  preferenceChecks: Partial<Record<"leg_insertion" | "rustling" | "thickness_thick", "conflict" | "unknown">>;
  allergy: {
    status: "safe" | "has" | "unknown" | "not_applicable";
    registeredStatus: "unknown" | "none" | "has" | null;
    reasonCode: "pet_allergy_unknown" | "no_ingredients" | "unlisted_allergy" | "unread_ingredient" | "egg_with_chicken" | null;
    /** 이 상품에 없다고 확인한 알레르기 원료. 대화에서 말한 것도 들어 있다 */
    checkedAllergies: string[];
    checkedExclusions: string[];
    matchedIngredients: string[];
  };
  size: {
    status: "fit" | "ambiguous" | "unfit" | "unknown" | "not_applicable";
    recommendedSizeId: string | null;
    recommendedSizeLabel: string | null;
    closestSizeLabel?: string | null;
    limitingPart: "neck" | "chest" | "back" | null;
    slackCm: number | null;
    chestSlackCm?: number | null;
    missingDogParts: string[];
    missingProductParts: string[];
    availability: "available" | "sold_out" | "unlinked" | null;
  };
}

export type TableSelection = { key: string; productId: string | null };
/** 일반 추천 한 개를 고르거나 푼다. 같은 품목에서 여러 개를 고를 수 있다. */
export type RowPick = { key: string; productId: string; isPicked: boolean };
export type WornPreview = { productId: string; sizeLabel: string };
export type ShoppingRow = {
  fittings?: Record<string, ProductSizeVerdict>;
  chestCm?: number | null;
  previousChest?: boolean;
  notices?: Record<string, string>;
  key: string; label: string; selectedIds: string[]; quantity: number;
  cards: (ShoppingProduct & { bucket: "recommended" | "needs_check" | "excluded" })[];
};
export type Replacement = {
  approvalId: string | null; approved: boolean;
  offerRevision?: string | null; optionName?: string | null;
  sourceProductId: string; sourceOptionId: string; quantity: number;
  productId: string; optionId: string; unitPrice: number;
};
export type ReplacementConfirmation = Pick<Replacement,
  "sourceProductId" | "sourceOptionId" | "quantity" | "productId" | "optionId" | "unitPrice"
> & { offerRevision: string };

type SessionMeasurements = Pick<DogProfile, "neckCm" | "chestCm" | "backCm" | "weightKg">;

export interface ShoppingTurnResponse {
  panelTarget?: { key: string; productId?: string | null } | null;
  measurements?: SessionMeasurements;
  table?: ShoppingRow[];
  replacement?: Replacement | null;
  replacementUnavailable?: boolean;
  status: "evaluated" | "clarification";
  petId: string;
  reply: string;
  quickReplies: string[];
  conditions: string[];
  activeConditions: string[];
  sessionId: string;
  result: {
    recommended: ShoppingProduct[];
    needsCheck: ShoppingProduct[];
    excluded: ShoppingProduct[];
  } | null;
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

export interface ChatSession {
  measurements?: SessionMeasurements;
  table?: ShoppingRow[];
  sessionId: string;
  petId: string;
  messages: ChatMessage[];
  activeConditions: string[];
  replacement?: Replacement | null;
  replacementUnavailable?: boolean;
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
