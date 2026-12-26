export type SellerSaleStatus = "on_sale" | "sold_out" | "pending_review";
export type SellerInspectionStatus = "verified" | "needs_review" | "unconfirmed";
export type SellerProductCategory =
  | "food"
  | "snack"
  | "health"
  | "clothes"
  | "outdoor"
  | "hygiene"
  | "living"
  | "toy";
export type SellerSizeMeasureType = "garment" | "body";
export type SellerMeasureBasis = "single_x2" | "circumference" | "unknown";
export type SellerUrgentRequestType = "ai_extract" | "fit_correction" | "ingredient_check";
export type SellerOrderStatus = "new" | "preparing" | "shipping" | "delivered";
export type SellerQnaActionType = "set_size" | "set_ingredient" | "set_measure_basis" | "reply_only";
export type SellerQnaInquiryType = "size_missing" | "ingredient_source" | "measure_basis" | "general";
export type IngredientConfirmStatus =
  | "unconfirmed"
  | "pending_review"
  | "confirmed_included"
  | "confirmed_excluded";
export type SellerInspectionKind = "ai_extract" | "fit_correction";
export type SellerInspectionDecision = "approved" | "modified" | "rejected";
export type SellerProductAction = "draft" | "publish";

export type SellerSpecCellStatus =
  | "verified"
  | "pending_anomaly"
  | "pending_low_confidence"
  | "missing_fixed"
  | "approved"
  | "rejected";

export interface SellerStore { storeId: string; storeName: string; }
export interface SellerDescriptionBlock { type: string; text?: string; imageUrl?: string; }
export interface ShipSellerOrderPayload { carrier: string; trackingNumber: string; }
export interface ReplySellerReviewPayload { sellerReply: string; }
export interface SellerOrderCounts { all: number; new: number; preparing: number; shipping: number; delivered: number; }

export interface SellerDashboardBadges {
  pendingOrders: number;
  preparingOrders: number;
  pendingQna: number;
  pendingInspections: number;
  fitCorrections: number;
}

export interface SellerDashboardKpis {
  todayNewOrders: number;
  preparingOrders: number;
  unansweredQna: number;
  pendingInspections: number;
}

export interface SellerUrgentRequest {
  id: string;
  productId: string;
  productName: string;
  type: SellerUrgentRequestType;
  title: string;
  summary: string;
  severity: "warn" | "danger";
  targetHref: string;
}

export interface SellerDashboardProduct {
  productId: string;
  name: string;
  brand: string;
  category: string;
  categoryDetail: string | null;
  price: number;
  stock: number;
  saleStatus: SellerSaleStatus;
  inspectionStatus: SellerInspectionStatus;
  pendingCellCount: number;
  publishedSpecVersion: number;
  imageUrl: string;
  updatedAt: string;
}

export interface SellerDashboardData {
  store: SellerStore;
  badges: SellerDashboardBadges;
  kpis: SellerDashboardKpis;
  urgentRequests: SellerUrgentRequest[];
  products: SellerDashboardProduct[];
}



export interface SellerProductSize {
  sizeId?: string;
  sizeLabel: string;
  neckCm: number | null;
  chestCm: number | null;
  backCm: number | null;
  sleeveCm: number | null;
  widthCm: number | null;
  sortOrder: number;
}

export interface SellerProductOption {
  optionId?: string;
  sizeLabel: string | null;
  name: string;
  extraPrice: number;
  stock: number;
  isActive: boolean;
  sortOrder: number;
}

export interface SellerSpecCell {
  cellId: string;
  sizeLabel: string;
  measureKey: string;
  extractedValue: string | null;
  confirmedValue: string | null;
  confidence: number | null;
  cellStatus: SellerSpecCellStatus;
  anomalyReason: string | null;
  cropRef: string | null;
  measureBasis: SellerMeasureBasis;
  isPublishedSynced: boolean;
}

export interface SellerShippingPolicy { shippingFee: number; freeThreshold: number; courier: string; returnFee: number; exchangeFee: number; returnNotice: string; }

export interface SellerProductDetail {
  productId: string;
  name: string;
  brand: string;
  category: SellerProductCategory;
  categoryDetail: string | null;
  price: number;
  imageUrl: string;
  saleStatus: SellerSaleStatus;
  isStretchy: boolean;
  sizeMeasureType: SellerSizeMeasureType;
  rawIngredients: string | null;
  rawMaterials: string | null;
  tags: string[];
  description: SellerDescriptionBlock[];
  publishedSpecVersion: number;
  aiExtractStatus: string;
  sizes: SellerProductSize[];
  options: SellerProductOption[];
  specCells: SellerSpecCell[];
  searchKeywords: string[];
  noticeInfo: Record<string, string>;
  shippingPolicy: SellerShippingPolicy;
}

export type SellerProductPayload = Omit<
  SellerProductDetail,
  "productId" | "publishedSpecVersion" | "aiExtractStatus"
> & {
  productId?: string;
  publishedSpecVersion?: number;
  aiExtractStatus?: string;
  action: SellerProductAction;
};

export interface SellerOrderItem {
  itemId: string;
  productId: string;
  name: string;
  option: string;
  quantity: number;
  unitPrice: number;
}

export interface SellerOrder {
  orderId: string;
  orderCode: string;
  createdAt: string;
  status: SellerOrderStatus;
  recipientName: string;
  phone: string;
  postalCode: string;
  address: string;
  addressDetail: string | null;
  deliveryRequest: string | null;
  paymentMethod: string;
  subtotal: number;
  shipping: number;
  total: number;
  carrier: string | null;
  trackingNumber: string | null;
  confirmedAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  items: SellerOrderItem[];
}

export interface SellerOrdersResponse { counts: SellerOrderCounts; orders: SellerOrder[]; }

export interface SellerQnaInquiryItem {
  inquiryId: string;
  buyerLabel: string;
  questionText: string;
  waitingPetCount: number;
  createdAt: string;
}

export interface SellerQnaCluster {
  clusterKey: string;
  representativeInquiryId: string;
  productId: string;
  productName: string;
  inquiryType: SellerQnaInquiryType;
  targetField: string | null;
  sizeLabel: string | null;
  questionCount: number;
  waitingPetCount: number;
  ingredientConfirmStatus: IngredientConfirmStatus;
  sampleQuestions: string[];
  inquiries: SellerQnaInquiryItem[];
}

export interface SellerAiAnswered {
  inquiryId: string;
  productId: string;
  productName: string;
  inquiryType: SellerQnaInquiryType;
  buyerLabel: string;
  questionText: string;
  aiAnswer: string | null;
  evidenceSource: string | null;
  answeredAt: string | null;
}

export interface SellerQnaSummary { todayIncoming: number; aiAnsweredCount: number; pendingSellerCount: number; pendingClusterCount: number; }
export interface SellerQnaData { summary: SellerQnaSummary; pendingClusters: SellerQnaCluster[]; aiAnsweredList: SellerAiAnswered[]; }

export interface ResolveSellerQnaPayload {
  actionType: SellerQnaActionType;
  resolvedValue?: string;
  ingredientConfirmStatus?: "confirmed_included" | "confirmed_excluded" | "unconfirmed";
  measureBasis?: "single_x2" | "circumference";
  answerText?: string;
}

export interface ResolveSellerQnaResponse {
  resolvedCount: number;
  affectedWaitingPets: number;
  qna: SellerQnaData;
}

export interface SellerInspectionItem {
  inspectionId: string;
  productId: string;
  productName: string;
  inspectionType: SellerInspectionKind;
  targetField: string;
  sizeLabel: string | null;
  currentValue: string | null;
  proposedValue: string | null;
  appliedValue?: string | null;
  cropRef: string | null;
  evidenceSummary: string;
  status: "pending" | SellerInspectionDecision;
  decisionNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface SellerInspectionsResponse { pendingCount: number; fitCorrectionCount: number; items: SellerInspectionItem[]; }
export interface DecideSellerInspectionPayload { decision: SellerInspectionDecision; modifiedValue?: string; decisionNote?: string; }

export interface SellerReviewItem {
  reviewId: string;
  productId: string;
  productName: string;
  source: string;
  rating: number | null;
  content: string | null;
  breed: string | null;
  weightKg: number | null;
  chestCm: number | null;
  sizeLabel: string | null;
  answers: Record<string, string> | null;
  imageUrls?: string[];
  sellerReply: string | null;
  sellerRepliedAt: string | null;
  sellerReplyUpdatedAt?: string | null;
  createdAt: string;
}

export interface SellerReviewsResponse {
  summary: { totalCount: number; averageRating: number; unansweredCount: number; fitIssueCount: number };
  repeatFitIssueProducts: Array<{ productId: string; productName: string; issueCount: number }>;
  reviews: SellerReviewItem[];
}
