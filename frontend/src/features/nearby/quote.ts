export type QuoteOption = {
  optionId: string;
  name: string;
  amountType: "fixed" | "percent";
  amount: number;
  isPerNight: boolean;
  extraMinutes: number | null;
};

export function optionLabel(option: QuoteOption) {
  const price = option.amountType === "percent" ? `${option.amount}%` : won(option.amount);
  const unit = option.isPerNight ? "1박당 " : "";
  return `${unit}+${price}${option.extraMinutes ? ` · +${option.extraMinutes}분` : ""}`;
}

export type QuoteService = {
  serviceId: string;
  serviceType: "grooming" | "hotel";
  name: string;
  description: string | null;
  price: number;
  extraOptions?: QuoteOption[];
  weightPricing: { price: number }[] | null;
};

export type QuotePlace = {
  placeId: string;
  name: string;
  address: string;
  categories: ("grooming" | "hotel" | "hospital")[];
  isDemo: boolean;
  imageUrl?: string | null;
  description?: string | null;
  services?: QuoteService[];
  requirements?: string[];
  cancelPolicy?: string | null;
  checkInTime?: string | null;
  checkOutTime?: string | null;
};

export type Schedule = { startAt: string } | { checkInDate: string; checkOutDate: string };
export type QuoteRequest = Schedule & {
  petId: string;
  serviceId: string;
  selectedOptions: { optionId: string }[];
};

export type Quote = {
  estimatedPrice: number | null;
  bookingMode: "auto" | "manual" | null;
  basePrice: number | null;
  durationMinutes: number | null;
  nights: number | null;
  options: { optionId: string; name: string; amount: number }[];
  onSiteFeeNotes: string[];
  unavailableMessage: string | null;
};

export type ReservationRequest = QuoteRequest & {
  placeId: string;
  reviewedQuote: Quote;
  requirements: string[];
  cancelPolicy: string | null;
  requirementsAccepted: boolean;
  cancelPolicyAccepted: boolean;
  checkInTime?: string | null;
  checkOutTime?: string | null;
};

export type ReservationReceipt = {
  reservationId: string;
  status: "pending" | "confirmed";
  approvalExpiresAt: string | null;
  totalPrice: number;
};

export function koreaToday() {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function quoteSchedule(
  serviceType: QuoteService["serviceType"],
  date: string,
  time: string,
  checkOut: string,
): Schedule | null {
  if (!date || date < koreaToday()) return null;
  if (serviceType === "hotel") {
    return checkOut > date ? { checkInDate: date, checkOutDate: checkOut } : null;
  }
  if (!time) return null;
  const startAt = `${date}T${time}:00+09:00`;
  return Date.parse(startAt) > Date.now() ? { startAt } : null;
}

export function won(amount: number) {
  return `${amount.toLocaleString("ko-KR")}원`;
}
