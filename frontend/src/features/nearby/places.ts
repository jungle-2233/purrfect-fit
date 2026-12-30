// 한국문화정보원 2025-03-24판. 지도 검증용 세 지역의 지도 표본.
// 원본 https://www.data.go.kr/data/15111389/fileData.do
import places from "./places.json" with { type: "json" };

export const centers = {
  성동구: { station: "서울숲역", latitude: 37.54365, longitude: 127.04469, radiusKm: 3 },
  성북구: { station: "길음역", latitude: 37.60339, longitude: 127.02505, radiusKm: 1.5 },
  강남구: { station: "역삼역", latitude: 37.50066, longitude: 127.03643, radiusKm: 1.5 },
};
export type Region = keyof typeof centers;
export const categories = ["all", "grooming", "hotel", "hospital"] as const;
export const categoryLabels: Record<Category, string> = {
  all: "전체", grooming: "미용", hotel: "호텔", hospital: "동물병원",
};
export type Category = typeof categories[number];
type Point = { latitude: number; longitude: number };

function distance(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(12742000 * Math.asin(Math.sqrt(h)));
}

export function placesFor(region: Region, category: Category) {
  return places
    .filter((p) => p.region === region && (category === "all" || p.categories.includes(category)))
    .map((p) => ({ ...p, meters: distance(centers[region], p) }))
    .sort((a, b) => a.meters - b.meters);
}

export type Place = ReturnType<typeof placesFor>[number];

export function distanceLabel(meters: number) {
  return meters < 1000 ? meters + "m" : (meters / 1000).toFixed(1) + "km";
}

export function mapLink(place: Place) {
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
