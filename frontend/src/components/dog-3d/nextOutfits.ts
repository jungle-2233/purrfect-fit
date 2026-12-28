import type { DogOutfit } from "./clothItem";

// 곧 입힐 것 같은 옷들. 상품 카드가 있는 쪽에서 적어 두면, 3D 강아지가 쉬는 동안 미리 만들어 두었다가 누를 때 바로 입는다.
let outfits: DogOutfit[] = [];
const watchers = new Set<() => void>();

/** 곧 입힐 것 같은 옷들을 바꾼다. 앞에 있는 것부터 만든다. */
export function setNextOutfits(next: DogOutfit[]) {
  outfits = next;
  for (const notify of watchers) notify();
}

/** 지금 적혀 있는 옷들을 바로 한 번, 그 뒤로는 바뀔 때마다 알려 준다. 돌려받은 함수를 부르면 그만 알린다. */
export function watchNextOutfits(onChange: (outfits: DogOutfit[]) => void) {
  const notify = () => onChange(outfits);
  watchers.add(notify);
  notify();
  return () => {
    watchers.delete(notify);
  };
}
