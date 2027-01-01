import type { PlaceInfo } from "./places";

type Rate = { price: number; durationMinutes: number | null };
type Band = Rate & { overKg: number | null; maxKg: number | null };
export type Service = Rate & {
  serviceId: string; name: string; description: string | null;
  serviceType: "grooming" | "hotel" | "hospital"; weightPricing: Band[] | null;
};
export type Detail = PlaceInfo & {
  isDemo: boolean; trialAvailable: boolean; is24Hours: boolean | null; hoursNote: string | null;
  description: string | null; imageUrl: string | null; imageUrls?: string[];
  hours: { weekday: number; open: string; close: string; breaks: { start: string; end: string }[] }[];
  services: Service[]; requirements: string[]; cancelPolicy: string | null;
  checkInTime: string | null; checkOutTime: string | null;
};

export function weightLabel({ overKg, maxKg }: Band) {
  return [overKg != null && `${overKg}kg 초과`, maxKg != null && `${maxKg}kg 이하`]
    .filter(Boolean).join(" · ") || "모든 체중";
}

export function rateLabel(rate: Rate, hotel: boolean) {
  const unit = hotel ? "1박" : rate.durationMinutes ? `${rate.durationMinutes}분` : "1회";
  return `${unit} · ${rate.price.toLocaleString("ko-KR")}원`;
}

export function schedule(hours: Detail["hours"]) {
  return Array.from("월화수목금토일", (day, index) => {
    const row = hours.find((item) => item.weekday === index);
    return { day, time: row ? `${row.open} – ${row.close}` : "휴무",
      breaks: row?.breaks.map((b) => b.start + " – " + b.end).join(", ") };
  });
}
