import type { SizeStatus } from "./productTypes";

export type SellerSaleStatus = "on_sale" | "sold_out" | "pending_review";
export type SellerInspectionStatus = "verified" | "needs_review" | "unconfirmed";

export interface SellerStore {
  storeId: string;
  storeName: string;
}

export interface SellerDashboardBadges {
  pendingOrders: number;
  preparingOrders: number;
  pendingQna: number;
  unansweredReviews: number;
  pendingInspections: number;
  fitCorrections: number;
}

export interface SellerDashboardKpis {
  todayNewOrders: number;
  preparingOrders: number;
  unansweredQna: number;
  unansweredReviews: number;
  pendingInspections: number;
}

export interface SellerUrgentRequest {
  requestId: string;
  productId: string;
  productName: string;
  type: "ai_extract" | "fit_correction" | "ingredient_check";
  title: string;
  summary: string;
  severity: "warn" | "danger";
  targetHref: string;
}

export interface SellerProductOption {
  optionId: string;
  name: string;
  stock: number;
}

export interface SellerDashboardProduct {
  productId: string;
  name: string;
  brand: string;
  category: string;
  categoryName: string;
  categoryDetail: string | null;
  price: number;
  /** 옵션 재고의 합 */
  stock: number;
  options: SellerProductOption[];
  saleStatus: SellerSaleStatus;
  inspectionStatus: SellerInspectionStatus;
  pendingCellCount: number;
  publishedSpecVersion: number;
  /** 옷이 아니면 null */
  sizeStatus: SizeStatus | null;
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
