export const centers = {
  성동구: { station: "서울숲역", latitude: 37.54365, longitude: 127.04469 },
  성북구: { station: "길음역", latitude: 37.60339, longitude: 127.02505 },
  강남구: { station: "역삼역", latitude: 37.50066, longitude: 127.03643 },
};
export type Region = keyof typeof centers;
export const categories = ["all", "grooming", "hotel", "hospital"] as const;
export const categoryLabels: Record<Category, string> = {
  all: "전체", grooming: "미용", hotel: "호텔", hospital: "동물병원",
};
export type Category = typeof categories[number];
export type Point = { latitude: number; longitude: number };

export type SearchCenter = Point & { label: string };

export type PlaceInfo = Point & {
  placeId: string;
  name: string;
  address: string;
  phone: string | null;
  categories: Exclude<Category, "all">[];
};

export type Place = PlaceInfo & {
  distanceMeters: number;
  is24Hours: boolean | null;
  hoursNote: string | null;
};

export function nearbyPath({ latitude, longitude }: Point, category: Category, only24Hours = false, openNow = false) {
  const query = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude) });
  if (category === "hospital") {
    if (only24Hours) query.set("only24Hours", "true");
    if (openNow) query.set("openNow", "true");
    return "/api/hospitals?" + query;
  }
  if (category !== "all") query.set("category", category);
  return "/api/places?" + query;
}

export function distanceLabel(meters: number) {
  return meters < 1000 ? meters + "m" : (meters / 1000).toFixed(1) + "km";
}

export function mapLink(place: PlaceInfo) {
  return "https://map.kakao.com/link/to/" + encodeURIComponent(place.name) +
    "," + place.latitude + "," + place.longitude;
}

// 좌표가 같은 업체는 한 오버레이 안에 각자의 목록 번호를 나란히 표시한다.
export function pinGroups(places: Point[]) {
  const groups = new Map<string, number[]>();
  places.forEach(({ latitude, longitude }, index) => {
    const key = latitude + "," + longitude;
    const group = groups.get(key);
    if (group) group.push(index);
    else groups.set(key, [index]);
  });
  return [...groups.values()];
}

export function matchesPlaceName(name: string, term: string) {
  const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, "");
  return normalize(name).includes(normalize(term));
}

export type NearbySnapshot = {
  filter?: string;
  center: SearchCenter;
  category: Category;
  only24Hours: boolean;
  openNow: boolean;
  placeId: string;
  scrollTop: number;
};

export function restoreSelection(places: Pick<Place, "placeId">[], placeId?: string) {
  const index = places.findIndex(place => place.placeId === placeId);
  return index < 0 ? null : index;
}
