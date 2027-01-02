import type { QuotePrefill } from "@/lib/quotePrefill";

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
  imageUrl?: string | null;
  serviceId: string;
  serviceType: "grooming" | "hotel" | "hospital";
  name: string;
  description: string | null;
  price: number;
  extraOptions?: QuoteOption[];
  weightPricing: { price: number }[] | null;
};

export function quotePath(placeId: string, preferHotel = false, prefill?: QuotePrefill) {
  const params = new URLSearchParams(preferHotel ? { service: "hotel" } : {});
  for (const [key, value] of Object.entries(prefill ?? {})) params.set(key, value);
  return `/nearby/${placeId}/quote${params.size ? `?${params}` : ""}`;
}

export function initialQuoteService(
  services: Pick<QuoteService, "serviceId" | "serviceType">[], preferHotel: boolean,
) {
  return (preferHotel ? services.find(service => service.serviceType === "hotel") : undefined)
    ?.serviceId ?? services[0]?.serviceId;
}

export function initialQuoteFields(
  services: Pick<QuoteService, "serviceId" | "serviceType">[],
  pets: { petId: string }[],
  preferHotel: boolean,
  prefill: QuotePrefill = {},
) {
  const hasPrefill = Object.keys(prefill).length > 0;
  const kind = preferHotel ? "hotel" : "grooming";
  const candidates = hasPrefill ? services.filter(service => service.serviceType === kind) : services;
  const serviceId = candidates.find(service => service.serviceId === prefill.serviceId)?.serviceId ??
    initialQuoteService(candidates.length ? candidates : services, preferHotel);
  const petId = pets.find(pet => pet.petId === prefill.petId)?.petId ?? pets[0].petId;
  const fields = { petId, serviceId, date: "", time: "", checkOut: "" };
  if (!candidates.length) return fields;
  if (kind === "hotel") {
    const date = prefill.checkInDate ?? "";
    const limits = scheduleLimits(date);
    if (!limits.valid) return fields;
    const checkOut = prefill.checkOutDate ?? "";
    return { ...fields, date, checkOut: quoteSchedule("hotel", date, "", checkOut) ? checkOut : "" };
  }
  if (!prefill.startAt || !isDay(prefill.startAt.slice(0, 10))) return fields;
  const start = Date.parse(prefill.startAt);
  if (!Number.isFinite(start)) return fields;
  const local = new Date(start + 9 * 60 * 60 * 1000).toISOString();
  const date = local.slice(0, 10);
  const time = local.slice(11, 16);
  return quoteSchedule("grooming", date, time, "") ? { ...fields, date, time } : fields;
}

export type QuotePlace = {
  placeId: string;
  name: string;
  address: string;
  categories: ("grooming" | "hotel" | "hospital")[];
  isDemo: boolean; trialAvailable: boolean;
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
  requestNote?: string;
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

function addDays(date: string, days: number) {
  const day = new Date(date + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

function isDay(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && addDays(value, 0) === value;
}

export function scheduleLimits(checkIn: string) {
  const today = koreaToday();
  const lastStart = addDays(today, 90);
  const valid = isDay(checkIn) && checkIn >= today && checkIn <= lastStart;
  return {
    today, lastStart, valid,
    firstCheckout: addDays(valid ? checkIn : today, 1),
    lastCheckout: addDays(valid ? checkIn : lastStart, 30),
  };
}

export function quoteSchedule(
  serviceType: QuoteService["serviceType"],
  date: string,
  time: string,
  checkOut: string,
): Schedule | null {
  const { valid, firstCheckout, lastCheckout } = scheduleLimits(date);
  if (!valid) return null;
  if (serviceType === "hotel") {
    if (!isDay(checkOut) || checkOut < firstCheckout || checkOut > lastCheckout) return null;
    return { checkInDate: date, checkOutDate: checkOut };
  }
  if (!time) return null;
  const startAt = `${date}T${time}:00+09:00`;
  return Date.parse(startAt) > Date.now() ? { startAt } : null;
}

export function won(amount: number) {
  return `${amount.toLocaleString("ko-KR")}원`;
}
