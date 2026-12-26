export interface SellerReviewSummary {
  totalCount: number;
  averageRating: number | null;
  unansweredCount: number;
  fitIssueCount: number;
}

export interface RepeatFitIssueProduct {
  productId: string;
  productName: string;
  issueCount: number;
}

export interface SellerReviewItem {
  reviewId: string;
  productId: string;
  productName: string;
  productCategory: string;
  source: string;
  rating: number | null;
  content: string | null;
  breed: string | null;
  weightKg: number | null;
  chestCm: number | null;
  sizeLabel: string | null;
  answers: Record<string, string> | null;
  imageUrls: string[];
  sellerReply: string | null;
  sellerRepliedAt: string | null;
  sellerReplyUpdatedAt: string | null;
  createdAt: string;
}

export interface SellerReviewsResponse {
  summary: SellerReviewSummary;
  repeatFitIssueProducts: RepeatFitIssueProduct[];
  reviews: SellerReviewItem[];
}

export interface ReplyReviewPayload {
  sellerReply: string;
}
