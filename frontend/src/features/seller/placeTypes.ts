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
  imageUrl: string | null;
}

/** 요금표 사진에서 읽은 메뉴·객실. 저장하지 않은 초안이고, 못 읽은 칸은 null이다. */
export interface ServiceDraft extends Pick<ServiceInput, "serviceType" | "name" | "price" | "durationMinutes" | "extraOptions"> {
  /** label은 사진에 적힌 구간 글자. 예: "소형견" */
  weightPricing: (Omit<WeightBand, "price"> & { price: number | null; label: string | null })[] | null;
}

export interface PricePhotoRead {
  services: ServiceDraft[];
  /** 옮기지 못했거나 사장님이 확인해야 하는 것 */
  notes: string[];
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

export interface PlacePhoto {
  photoId: string;
  imageUrl: string;
}

export interface SellerPlace extends PlaceUpdate {
  placeId: string;
  isActive: boolean;
  /** 맨 앞이 대표 사진이다. */
  photos: PlacePhoto[];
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
