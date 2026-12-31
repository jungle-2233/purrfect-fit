import type { FieldPlace } from "@/components/dog-3d/AnimatedDogViewer";

/** 화면(px)에서 이름표가 놓일 네모. x와 y는 왼쪽 위 */
type Box = { x: number; y: number; width: number; height: number };
type Size = { width: number; height: number };
export type TagSize = Size & { place: FieldPlace };

const EDGE = 8; // 화면 가장자리와 띄우는 거리
const TOP = 84; // 위쪽 메뉴와 겹치지 않게 띄우는 거리
const GAP = 4; // 이름표끼리 띄우는 거리
const EASE = 0.18; // 비켜 주는 자리로 한 번에 이만큼씩 옮긴다

const within = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));
const isOver = (a: Box, b: Box) => a.x < b.x + b.width + GAP && b.x < a.x + a.width + GAP && a.y < b.y + b.height + GAP && b.y < a.y + a.height + GAP;

/** 머리 위 자리. 화면 밖에 있으면 가까운 가장자리, 카메라 뒤에 있으면 돌아봤을 때 나오는 쪽 가장자리 */
function aboveHead({ place, width, height }: TagSize, screen: Size): Box {
  const x = place.isBehind ? (place.x < 0.5 ? 1 : 0) : place.x; // 뒤에 있으면 왼쪽과 오른쪽이 뒤집혀 나온다
  const y = place.isBehind ? 0.5 : place.y;
  return {
    x: within(x * screen.width - width / 2, EDGE, screen.width - width - EDGE),
    y: within(y * screen.height - height, TOP, screen.height - height - EDGE),
    width,
    height,
  };
}

/**
 * 이름표가 겹치지 않게 자리를 정한다. 내 강아지와 가까운 강아지가 먼저 자리를 잡고, 뒤에 있는 강아지의 이름표가 위로 비킨다.
 * 갑자기 튀지 않게 비키는 거리를 기억해 서서히 옮긴다.
 */
export function createTagLayout() {
  const lifts = new Map<string | null, number>();
  return (tags: TagSize[], screen: Size): Map<string | null, { x: number; y: number }> => {
    const taken: Box[] = [];
    const spots = new Map<string | null, { x: number; y: number }>();
    const order = [...tags].sort((a, b) => Number(b.place.id === null) - Number(a.place.id === null) || a.place.far - b.place.far);
    for (const tag of order) {
      const { id } = tag.place;
      const home = aboveHead(tag, screen);
      const box = { ...home };
      for (let other = taken.find((one) => isOver(box, one)); other && box.y > TOP; other = taken.find((one) => isOver(box, one))) {
        box.y = Math.max(TOP, other.y - box.height - GAP);
      }
      taken.push(box);
      const before = lifts.get(id) ?? home.y - box.y;
      const lift = before + (home.y - box.y - before) * EASE;
      lifts.set(id, lift);
      spots.set(id, { x: box.x, y: home.y - lift });
    }
    return spots;
  };
}
