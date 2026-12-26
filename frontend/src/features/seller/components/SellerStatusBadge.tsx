import type { SellerInspectionStatus, SellerSaleStatus } from "../types";

export type SellerBadgeTone = "safe" | "warn" | "danger" | "neutral";

const TONE_CLASSES: Record<SellerBadgeTone, string> = {
  safe: "bg-safe-soft text-safe",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-(--danger)",
  neutral: "bg-(--chip) text-(--brand)",
};

export function SellerStatusBadge({
  tone,
  label,
  className = "",
}: {
  tone: SellerBadgeTone;
  label: string;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-bold leading-none ${TONE_CLASSES[tone]} ${className}`}
    >
      {label}
    </span>
  );
}

export function getSaleStatusBadgeProps(status: SellerSaleStatus): {
  tone: SellerBadgeTone;
  label: string;
} {
  switch (status) {
    case "on_sale":
      return { tone: "safe", label: "판매 중" };
    case "sold_out":
      return { tone: "danger", label: "품절" };
    case "pending_review":
      return { tone: "warn", label: "등록 대기" };
  }
}

export function getInspectionStatusBadgeProps(
  status: SellerInspectionStatus,
  pendingCellCount = 0,
): {
  tone: SellerBadgeTone;
  label: string;
} {
  switch (status) {
    case "verified":
      return { tone: "safe", label: "정상" };
    case "needs_review":
      return {
        tone: "warn",
        label: pendingCellCount > 0 ? `확인 필요 (${pendingCellCount})` : "확인 필요",
      };
    case "unconfirmed":
      return { tone: "danger", label: "미입력" };
  }
}
