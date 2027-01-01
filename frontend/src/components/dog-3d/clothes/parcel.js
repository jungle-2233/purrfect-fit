// 만든 옷을 일꾼(workroom.js)이 화면에 보낼 수 있는 자료로 싸고, 화면에서 다시 푼다. three.js의 물건은 그대로 보낼 수 없다.
import * as THREE from "three";

const listsOf = (geometry) =>
  geometry && {
    index: geometry.index.array,
    count: geometry.instanceCount, // 같은 모양을 되풀이해 그리는 것에만 있다
    lists: Object.entries(geometry.attributes).map(([name, a]) => [
      name,
      { array: a.array, size: a.itemSize, normalized: a.normalized, each: !!a.isInstancedBufferAttribute },
    ]),
  };

/** @param made makeDress의 결과 */
export function wrap({ geometry, fur, thread, picture, back, swings, slack, touch }) {
  const { data, width, height } = picture.image;
  return {
    geometry: listsOf(geometry),
    fur: listsOf(fur),
    thread: listsOf(thread),
    picture: { data, width, height },
    back,
    swings,
    slack,
    under: touch.cover.under, // 살의 점마다 옷에 덮인 정도
    hooded: Boolean(touch.body.hooded), // 모자를 머리에 쓴 옷인지
    press: touch.body.marks ?? null, // 살의 점마다 작은 옷에 눌린 정도
  };
}

/** wrap으로 싼 것을 화면에 그릴 수 있게 푼다 */
export function unwrap({ geometry, fur, thread, picture, ...rest }) {
  const shared = new Map(); // 옷감과 털 부품은 같은 점을 쓴다. 그래픽 카드에 두 번 올리지 않게 하나로 둔다
  const toGeometry = (from) => {
    if (!from) return null;
    const { index, count, lists } = from,
      made = count === undefined ? new THREE.BufferGeometry() : new THREE.InstancedBufferGeometry();
    for (const [name, { array, size, normalized, each }] of lists) {
      if (!shared.has(array)) {
        const Attribute = each ? THREE.InstancedBufferAttribute : THREE.BufferAttribute;
        shared.set(array, new Attribute(array, size, normalized));
      }
      made.setAttribute(name, shared.get(array));
    }
    if (count !== undefined) made.instanceCount = count;
    return made.setIndex(new THREE.BufferAttribute(index, 1));
  };
  const { data, width, height } = picture,
    moves = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  moves.needsUpdate = true;
  return {
    ...rest,
    geometry: toGeometry(geometry),
    fur: toGeometry(fur),
    thread: toGeometry(thread),
    picture: moves,
  };
}
