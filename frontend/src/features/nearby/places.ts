// 한국문화정보원 2025-03-24판. 지도 검증용 두 지역의 반경 1.5km 표본.
// 원본 https://www.data.go.kr/data/15111389/fileData.do
import places from "./places.json" with { type: "json" };

export const centers = {
  성북구: { latitude: 37.60916167, longitude: 127.022785 },
  강남구: { latitude: 37.49933085, longitude: 127.042877 },
};
export type Region = keyof typeof centers;
export const categories = ["전체", "미용", "위탁호텔", "동물병원"] as const;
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
    .filter((p) => p.region === region && (category === "전체" || p.categories.includes(category)))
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
