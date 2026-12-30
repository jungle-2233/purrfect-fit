export type ServiceType = "grooming" | "hotel";

export interface BreakTime {
  start: string;
  end: string;
}

export interface DayHours {
  /** 0이 월요일. 목록에 없는 요일은 휴무다. */
  weekday: number;
  open: string;
  close: string;
  breaks: BreakTime[];
}

export interface WeightBand {
  overKg: number | null;
  maxKg: number | null;
  price: number;
  durationMinutes: number | null;
}

export interface ExtraOption {
  /** 새로 넣는 추가금은 비워 보내고 서버가 만든다. */
  id?: string;
  name: string;
  amountType: "fixed" | "percent" | "hourly";
  amount: number;
  isPerNight: boolean;
  extraMinutes: number | null;
  applyMode: "auto" | "guardian" | "onsite";
  autoRule: "breed" | "double_coat" | "date_range" | null;
  breedCodes: string[];
  startsOn: string | null;
  endsOn: string | null;
}

export interface ServiceInput {
  serviceType: ServiceType;
  name: string;
  description: string | null;
  price: number | null;
  durationMinutes: number | null;
  capacity: number | null;
  weightPricing: WeightBand[] | null;
  extraOptions: ExtraOption[];
  isActive: boolean;
}

export interface PlaceService extends ServiceInput {
  serviceId: string;
  price: number;
}

export interface PlaceUpdate {
  name: string;
  categories: ServiceType[];
  description: string | null;
  phone: string | null;
  businessHours: { hours: DayHours[] } | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  groomingCapacity: number | null;
  bookingMode: "auto" | "manual" | null;
  requirements: string[];
  cancelPolicy: string | null;
  /** 주소와 좌표는 셋을 함께 보낸다. */
  address: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface SellerPlace extends PlaceUpdate {
  placeId: string;
  isActive: boolean;
  services: PlaceService[];
  /** 공개하기 전에 채워야 할 것. 예: ["주소", "영업시간"] */
  missing: string[];
}

export interface AvailabilityInput {
  /** null이면 가게 전체 휴무이고 capacity는 0이다. */
  serviceId: string | null;
  startsAt: string;
  endsAt: string;
  capacity: number;
  reason: string | null;
}

export interface Availability extends AvailabilityInput {
  availabilityId: string;
}
