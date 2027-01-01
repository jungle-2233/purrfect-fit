// 친구 강아지들에게 입고 온 옷을 입힌다. 옷은 일꾼이 만들고(clothes/visit.js), 화면이 멈추지 않게 한 마리씩 입힌다.

const WAIT = 3000; // 처음 오는 친구는 옷을 입고 나타나게 이만큼(ms)까지 기다린다. 더 걸리면 먼저 오고 뒤에 입는다

/**
 * @param outfitOf (친구의 번호) => 입어야 하는 옷(DogOutfit). 없으면 null
 * @param camera,scene 옷을 그리는 셰이더를 미리 준비할 화면
 */
export function createDresser({ outfitOf, camera, scene, redraw, signal }) {
  const tried = new WeakMap(); // 친구 → 마지막으로 입힌(입히려고 한) 옷
  let dressing = null; // 입히는 중인 일
  const isLate = (friend) => outfitOf(friend.info.id) !== (tried.get(friend) ?? null);

  async function dress(friend) {
    const { dog, info } = friend, outfit = outfitOf(info.id);
    tried.set(friend, outfit);
    try {
      if (outfit) await dog.warmClothes(camera, scene).catch(() => {}); // 못 하면 처음 그릴 때 준비한다
      await dog.wear(outfit);
    } catch (error) {
      if (signal.aborted) return;
      console.error("친구 강아지의 옷을 입히지 못했어요.", error);
      await dog.wear(null); // 앞에 입던 옷이 남아 있지 않게
    }
    redraw();
  }

  return {
    /** 막 데려온 친구가 나타나기 전에 */
    async greet(friend) {
      if (!isLate(friend)) return;
      let alarm;
      const late = new Promise((done) => { alarm = setTimeout(done, WAIT); });
      await Promise.race([dress(friend), late]);
      clearTimeout(alarm);
    },
    /** 갈아입은 친구가 있는지 본다. friends() = 지금 나와 있는 친구들 */
    check(friends) {
      dressing ??= (async () => {
        for (let next; !signal.aborted && (next = friends().find(isLate));) await dress(next);
      })().finally(() => { dressing = null; });
    },
    get isBusy() { return dressing !== null; },
  };
}
