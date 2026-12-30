import type { ExtraOption, PlaceService, ServiceDraft, ServiceInput, ServiceType, WeightBand } from "./placeTypes";

/** 추가금을 언제 받는지. 서버의 applyMode와 autoRule을 하나로 고르게 합친 값이다. */
export type ExtraWhen = "double_coat" | "breed" | "date_range" | "guardian" | "onsite";

/** label은 요금표 사진에 적힌 구간 글자다. 저장하지 않는다. */
export type BandForm = { maxKg: string; price: string; minutes: string; label?: string };

export type ExtraForm = {
  id?: string;
  name: string;
  when: ExtraWhen;
  amountType: ExtraOption["amountType"];
  amount: string;
  minutes: string;
  isPerNight: boolean;
  breedCodes: string[];
  startsOn: string;
  endsOn: string;
};

export type ServiceForm = {
  serviceType: ServiceType;
  name: string;
  description: string;
  capacity: string;
  isActive: boolean;
  /** 체중과 관계없이 가격이 같은지. 그때는 bands의 첫 줄만 쓴다. */
  isFlat: boolean;
  /** 첫 구간의 시작 체중. 화면에서는 만들지 않지만 이미 있으면 지우지 않는다. */
  overKg: number | null;
  bands: BandForm[];
  extras: ExtraForm[];
};

export const EMPTY_BAND: BandForm = { maxKg: "", price: "", minutes: "" };

export const EMPTY_EXTRA: ExtraForm = {
  name: "", when: "guardian", amountType: "fixed", amount: "", minutes: "",
  isPerNight: false, breedCodes: [], startsOn: "", endsOn: "",
};

const text = (value: number | null) => (value === null ? "" : String(value));

export function toServiceForm(serviceType: ServiceType, service?: PlaceService | ServiceDraft): ServiceForm {
  const saved = service && "serviceId" in service ? service : undefined; // 사진에서 읽은 초안에는 없는 칸이 있다
  const bands: NonNullable<ServiceDraft["weightPricing"]> = service
    ? (service.weightPricing ?? [{ overKg: null, maxKg: null, price: service.price, durationMinutes: service.durationMinutes }]).map((band) => ({ label: null, ...band }))
    : [];
  return {
    serviceType,
    name: service?.name ?? "",
    description: saved?.description ?? "",
    capacity: text(saved?.capacity ?? null),
    isActive: saved?.isActive ?? true,
    isFlat: service ? service.weightPricing === null : false,
    overKg: service?.weightPricing?.[0]?.overKg ?? null,
    bands: service
      ? bands.map((band) => ({ maxKg: text(band.maxKg), price: text(band.price), minutes: text(band.durationMinutes), ...(band.label && { label: band.label }) }))
      : [EMPTY_BAND],
    extras: (service?.extraOptions ?? []).map((extra) => ({
      id: extra.id,
      name: extra.name,
      when: extra.autoRule ?? (extra.applyMode === "onsite" ? "onsite" : "guardian"),
      amountType: extra.amountType,
      amount: text(extra.amount),
      minutes: text(extra.extraMinutes),
      isPerNight: extra.isPerNight,
      breedCodes: extra.breedCodes,
      startsOn: extra.startsOn ?? "",
      endsOn: extra.endsOn ?? "",
    })),
  };
}

/** "45,000"도 받는다. 0 이상의 정수가 아니면 null. */
function whole(value: string): number | null {
  const digits = value.replaceAll(",", "").trim();
  return /^\d{1,9}$/.test(digits) ? Number(digits) : null;
}

class FormError extends Error {}

function need(value: string, label: string, min = 1): number {
  const number = whole(value);
  if (number === null || number < min) throw new FormError(`${label} ${min} 이상의 숫자로 적어 주세요.`);
  return number;
}

function toBands(form: ServiceForm): WeightBand[] {
  const isGrooming = form.serviceType === "grooming";
  let overKg = form.overKg;
  return form.bands.map((band, index) => {
    const label = form.isFlat ? "" : `${index + 1}번째 체중 구간의 `;
    const isLast = index === form.bands.length - 1;
    const maxKg = band.maxKg.trim() ? Number(band.maxKg) : null;
    if (!form.isFlat && ((maxKg === null && !isLast) || (maxKg !== null && !(maxKg > (overKg ?? 0))))) {
      throw new FormError(`${label}체중은 앞 구간보다 큰 숫자로 적어 주세요.`);
    }
    const row = {
      overKg,
      maxKg,
      price: need(band.price, `${label}가격은`, 0),
      durationMinutes: isGrooming ? need(band.minutes, `${label}걸리는 시간은`) : null,
    };
    overKg = maxKg;
    return row;
  });
}

function toExtra(extra: ExtraForm, isGrooming: boolean): ExtraOption {
  const name = extra.name.trim();
  if (!name) throw new FormError("추가금의 이름을 적어 주세요.");
  if (extra.when === "breed" && extra.breedCodes.length === 0) {
    throw new FormError(`'${name}' 추가금을 받을 견종을 골라 주세요.`);
  }
  const isDated = extra.when === "date_range";
  if (isDated && !(extra.startsOn && extra.endsOn && extra.startsOn <= extra.endsOn)) {
    throw new FormError(`'${name}' 추가금의 첫날과 마지막 날을 확인해 주세요.`);
  }
  const isManual = extra.when === "guardian" || extra.when === "onsite";
  return {
    ...(extra.id && { id: extra.id }),
    name,
    amountType: extra.when !== "onsite" && extra.amountType === "hourly" ? "fixed" : extra.amountType,
    amount: need(extra.amount, `'${name}' 추가금은`),
    isPerNight: !isGrooming && extra.isPerNight,
    extraMinutes: isGrooming && extra.minutes.trim() ? need(extra.minutes, `'${name}'의 추가 시간은`) : null,
    applyMode: extra.when === "onsite" ? "onsite" : extra.when === "guardian" ? "guardian" : "auto",
    autoRule: isManual ? null : (extra.when as "breed" | "double_coat" | "date_range"),
    breedCodes: extra.when === "breed" ? extra.breedCodes : [],
    startsOn: isDated ? extra.startsOn : null,
    endsOn: isDated ? extra.endsOn : null,
  };
}

/** 화면에 적은 글자를 서버에 보낼 값으로 바꾼다. 잘못 적었으면 고칠 곳을 알려 준다. */
export function toServiceInput(form: ServiceForm): { input: ServiceInput } | { error: string } {
  const isGrooming = form.serviceType === "grooming";
  try {
    const name = form.name.trim();
    if (!name) throw new FormError(isGrooming ? "메뉴 이름을 적어 주세요." : "객실 이름을 적어 주세요.");
    const capacity = isGrooming ? null : need(form.capacity, "객실 수는");
    const bands = toBands(form.isFlat ? { ...form, overKg: null, bands: [{ ...form.bands[0], maxKg: "" }] } : form);
    return {
      input: {
        serviceType: form.serviceType,
        name,
        description: form.description.trim() || null,
        capacity,
        isActive: form.isActive,
        price: form.isFlat ? bands[0].price : null,
        durationMinutes: form.isFlat ? bands[0].durationMinutes : null,
        weightPricing: form.isFlat ? null : bands,
        extraOptions: form.extras.map((extra) => toExtra(extra, isGrooming)),
      },
    };
  } catch (error) {
    if (error instanceof FormError) return { error: error.message };
    throw error;
  }
}

export const won = (price: number) => `${price.toLocaleString("ko-KR")}원`;

/** 예: "5kg까지", "5kg 넘고 10kg까지", "25kg 넘으면" */
export function bandLabel(overKg: number | string | null, maxKg: number | string | null): string {
  const over = overKg === null || overKg === "" ? "" : `${overKg}kg 넘`;
  if (maxKg === null || maxKg === "") return over ? `${over}으면` : "모든 체중";
  return `${over ? `${over}고 ` : ""}${maxKg}kg까지`;
}
