import type { SearchCenter } from "./places";

// 최초 진입에만 호출한다. 직접 선택하거나 화면을 떠나면 다음 단계로 진행하지 않는다.
export async function initialCenter(
  gps: () => Promise<SearchCenter>,
  read: (() => Promise<{ address: string } | null>) | undefined,
  search: (address: string) => Promise<SearchCenter[]>,
  active: () => boolean,
): Promise<SearchCenter | undefined> {
  try {
    const position = await gps();
    return active() ? position : undefined;
  } catch {
    if (!read || !active()) return;
  }
  try {
    const saved = await read();
    if (!saved?.address.trim() || !active()) return;
    const [point] = await search(saved.address);
    if (active() && point && Number.isFinite(point.latitude) && Number.isFinite(point.longitude)) {
      return { latitude: point.latitude, longitude: point.longitude, label: "기본 배송지" };
    }
  } catch {
    // 배송지 조회나 좌표 변환 실패 시 첫 화면의 서울숲역을 유지한다.
  }
}
