import { formatSellerCategoryPath } from "./categories";
import type {
  SellerDashboardProduct,
  SellerOrder,
  SellerQnaSummary,
  SellerReviewsResponse,
} from "./types";

export type AnalyticsPeriod = "7d" | "30d" | "all";

export interface DailySalesPoint {
  dateKey: string;
  label: string;
  revenue: number;
  orderCount: number;
}

export interface ProductSalesRank {
  name: string;
  quantity: number;
  revenue: number;
  sharePercent: number;
}

export interface CategorySalesShare {
  categoryLabel: string;
  revenue: number;
  sharePercent: number;
}

export interface SellerPerformanceMetrics {
  totalRevenue: number;
  orderCount: number;
  averageOrderValue: number;
  completionRate: number;
  averageRating: number;
  autoReplyRate: number;
  fitIssueRate: number;
  dailySeries: DailySalesPoint[];
  topProducts: ProductSalesRank[];
  categoryShares: CategorySalesShare[];
}

function toSeoulDateKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(date);
}

function toShortLabel(date: Date): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
  }).format(date);
}

export function filterOrdersByPeriod(
  orders: SellerOrder[],
  period: AnalyticsPeriod,
): SellerOrder[] {
  if (period === "all") return orders;
  const days = period === "7d" ? 7 : 30;
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return orders.filter((order) => {
    const time = new Date(order.createdAt).getTime();
    return Number.isNaN(time) || time >= cutoff;
  });
}

function buildDailySeries(orders: SellerOrder[], days = 7): DailySalesPoint[] {
  const buckets = new Map<string, DailySalesPoint>();
  const now = new Date();
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const day = new Date(now.getTime() - offset * 24 * 60 * 60 * 1000);
    const key = toSeoulDateKey(day);
    buckets.set(key, {
      dateKey: key,
      label: toShortLabel(day),
      revenue: 0,
      orderCount: 0,
    });
  }

  for (const order of orders) {
    const parsed = new Date(order.createdAt);
    if (Number.isNaN(parsed.getTime())) continue;
    const key = toSeoulDateKey(parsed);
    const target = buckets.get(key);
    if (!target) continue;
    target.revenue += order.total;
    target.orderCount += 1;
  }

  return Array.from(buckets.values());
}

export function computeSellerPerformance({
  orders,
  products,
  reviewSummary,
  qnaSummary,
  period = "all",
}: {
  orders: SellerOrder[];
  products: SellerDashboardProduct[];
  reviewSummary?: SellerReviewsResponse["summary"] | null;
  qnaSummary?: SellerQnaSummary | null;
  period?: AnalyticsPeriod;
}): SellerPerformanceMetrics {
  const scopedOrders = filterOrdersByPeriod(orders, period);
  const totalRevenue = scopedOrders.reduce((sum, order) => sum + order.total, 0);
  const orderCount = scopedOrders.length;
  const averageOrderValue = orderCount > 0 ? Math.round(totalRevenue / orderCount) : 0;
  const deliveredCount = scopedOrders.filter((o) => o.status === "delivered").length;
  const completionRate = orderCount > 0 ? Math.round((deliveredCount / orderCount) * 100) : 0;

  const averageRating = reviewSummary?.averageRating ?? 0;
  const fitIssueRate =
    reviewSummary && reviewSummary.totalCount > 0
      ? Math.round((reviewSummary.fitIssueCount / reviewSummary.totalCount) * 100)
      : 0;
  const totalQna = qnaSummary ? qnaSummary.aiAnsweredCount + qnaSummary.pendingSellerCount : 0;
  const autoReplyRate =
    qnaSummary && totalQna > 0
      ? Math.round((qnaSummary.aiAnsweredCount / totalQna) * 100)
      : 0;

  const productCategoryMap = new Map<string, string>();
  for (const product of products) {
    productCategoryMap.set(
      product.name,
      formatSellerCategoryPath(product.category, product.categoryDetail).split(" > ")[0] ?? "기타",
    );
  }

  const productTotals = new Map<string, { quantity: number; revenue: number }>();
  const categoryTotals = new Map<string, number>();

  for (const order of scopedOrders) {
    for (const item of order.items) {
      const itemRevenue = item.unitPrice * item.quantity;
      const existing = productTotals.get(item.name) ?? { quantity: 0, revenue: 0 };
      existing.quantity += item.quantity;
      existing.revenue += itemRevenue;
      productTotals.set(item.name, existing);

      const category = productCategoryMap.get(item.name) ?? "기타";
      categoryTotals.set(category, (categoryTotals.get(category) ?? 0) + itemRevenue);
    }
  }

  const itemRevenueSum = Array.from(productTotals.values()).reduce((s, v) => s + v.revenue, 0);
  const topProducts = Array.from(productTotals.entries())
    .map(([name, stats]) => ({
      name,
      quantity: stats.quantity,
      revenue: stats.revenue,
      sharePercent: itemRevenueSum > 0 ? Math.round((stats.revenue / itemRevenueSum) * 100) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);

  const categoryRevenueSum = Array.from(categoryTotals.values()).reduce((s, v) => s + v, 0);
  const categoryShares = Array.from(categoryTotals.entries())
    .map(([categoryLabel, revenue]) => ({
      categoryLabel,
      revenue,
      sharePercent: categoryRevenueSum > 0 ? Math.round((revenue / categoryRevenueSum) * 100) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  return {
    totalRevenue,
    orderCount,
    averageOrderValue,
    completionRate,
    averageRating,
    autoReplyRate,
    fitIssueRate,
    dailySeries: buildDailySeries(orders, period === "30d" ? 14 : 7),
    topProducts,
    categoryShares,
  };
}
