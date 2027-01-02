import type { PlaceSearchLocation } from "./shoppingApi";

type Point = Required<PlaceSearchLocation>;
type Dependencies = {
  search: (query: string) => Promise<Point[]>;
  gps: () => Promise<Point>;
  defaultAddress: () => Promise<{ address: string } | null>;
  geocode: (address: string) => Promise<Point[]>;
  fallback: Point;
};

const VENUE_REQUEST = /미용실|호텔(?!용|식)|맡길\s*(?:곳|업체)|(?:미용|숙박).{0,12}(?:업체|예약|가능|곳|추천|찾아|견적)/;
const ADDRESS = /(?:[가-힣0-9·]+(?:시|도|구|군|동|읍|면)\s+)*[가-힣0-9·]+(?:대로|로|길)\s*\d+(?:-\d+)?/;
const AREA = /(?:^|\s)((?:[가-힣0-9·]+(?:특별시|광역시|시|도|구|군)\s+)*[가-힣0-9·]+(?:역|동|구|군|읍|면))(?=\s|[,.?!]|$|(?:근처|주변|기준|에서|으로|에))/;
const NAMED_AREA = /^(?:혹시\s+)?([가-힣]{2,}(?:\s+[가-힣]{2,})?)\s*(?:근처|주변|기준|에서)/;

function namedLocation(message: string) {
  const query = ADDRESS.exec(message)?.[0] ?? AREA.exec(message)?.[1] ?? NAMED_AREA.exec(message)?.[1];
  return query && !/^(?:현재(?:\s*위치)?|내\s*위치|지금(?:\s*위치)?|우리\s*집|집|지역|여기|근처)$/.test(query)
    ? query
    : undefined;
}

export function wantsPlaceSearch(message: string, previousRequest = "") {
  return VENUE_REQUEST.test(message) ||
    (VENUE_REQUEST.test(previousRequest) && /입실|퇴실|체크인|체크아웃|\d+\s*(?:월|일|시|박|원)|내일|모레|주말/.test(message));
}

export async function resolvePlaceLocation(
  message: string, dependencies: Dependencies, previousRequest = "",
): Promise<Point> {
  const query = namedLocation(message) ?? namedLocation(previousRequest);
  if (query) {
    const points = await dependencies.search(query);
    const exact = points.filter(point => point.label === query || point.label.split(" ").at(-1) === query);
    const matches = exact.length ? exact : points;
    const [first] = matches;
    if (!first) throw new Error(`‘${query}’ 위치를 찾지 못했어요. 역명이나 도로명 주소를 확인해 주세요.`);
    if (matches.some(point => Math.abs(point.latitude - first.latitude) > 0.002 ||
      Math.abs(point.longitude - first.longitude) > 0.002)) {
      throw new Error(`‘${query}’가 여러 곳이에요. 시·구를 포함한 위치나 도로명 주소를 입력해 주세요.`);
    }
    return { latitude: first.latitude, longitude: first.longitude, label: first.label };
  }
  try {
    return await dependencies.gps();
  } catch {
    // 위치 권한과 기기 상태에 따라 기본 배송지 또는 서울숲역으로 이어진다.
  }
  try {
    const saved = await dependencies.defaultAddress();
    if (saved?.address.trim()) {
      const [point] = await dependencies.geocode(saved.address);
      if (point) return { ...point, label: "기본 배송지" };
    }
  } catch {
    // 배송지 조회나 주소 변환 실패 시에도 검색을 계속한다.
  }
  return dependencies.fallback;
}
