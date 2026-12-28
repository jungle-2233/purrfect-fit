// 3D 강아지가 뜨기 전에 다른 화면에서 옷만 미리 만들어 브라우저(shelf.js)에 둔다. 강아지가 뜨면 꺼내서 바로 입는다.
import { breedOf, motionOf, readDog } from "../animated/dog-file.js";
import { fitDog } from "../animated/fit.js";
import { applyLook, isLook, lookUniforms } from "../animated/look.js";
import { readBasis, toRatios } from "../animated/proportions.js";
import { readTones } from "../animated/tones.js";
import { nameOf, readOutfit } from "./order.js";
import { roomFor } from "./room.js";
import { createWorkroom } from "./workroom.js";

const HAIRS = ["root", "col", "bone", "wgt", "nor", "pts"];

/** 앞에 있는 것부터 받아 보고, 처음으로 받아지는 강아지를 쓴다. 사진으로 만드는 강아지는 아직 다 안 됐을 수 있다 */
async function firstDog([one, ...others]) {
  try {
    return { ...one, file: await readDog(one.baseUrl) };
  } catch (error) {
    if (!others.length) throw error;
    return firstDog(others);
  }
}

/** 치수와 특징을 화면의 강아지(animated/dog.js의 setLook)와 똑같이 맞춘다. 다르면 여기서 만든 옷을 화면에서 못 쓴다 */
function shapeOf({ meta, a }, breed, size, look) {
  const native = !meta.breed || breed.native === true,
    fur = Object.fromEntries(HAIRS.map((name) => [name, a[name]])),
    U = lookUniforms(),
    seen = isLook(look) ? look.ratios : null;
  applyLook(U, look, native ? null : breed, isLook(look) && !native ? readTones(fur.col) : null);
  const measure = () =>
    readBasis({ meta, reach: breed.reach, skin: { pos: a.sPos, idx: a.sIdx }, fur: { ...fur, n: meta.strands }, eye: a.EyeP }, breed);
  const ratios = Object.values(seen ?? {}).some(Number.isFinite) ? toRatios(seen, measure()) : {};
  return { fit: fitDog(size, ratios, breed), style: { curl: U.uCurl.value, long: U.uFurLong.value } };
}

/**
 * @param shelf 만든 옷을 두는 곳
 * @param busy 쉬지 않고 이어서 하는 시간(ms)
 * @param finish (맨 앞 강아지로 만들었는지) 맡은 옷을 다 만들어 두었거나 강아지를 못 받았을 때 부르는 함수
 * @returns plan({ dogs [{ baseUrl, look }], size, outfits [DogOutfit], isTouch, isLeaving }) 앞에 있는 옷부터 만든다.
 * 강아지는 처음 부를 때 한 번만 받는다. 다시 부르면 outfits를 먼저 만들고, isLeaving이면 지금 만들던 옷까지만 하고 나머지는 그만둔다
 */
export function createEarly(shelf, busy, finish) {
  const ids = new Map(); // 옷의 이름 → 부탁한 번호
  let queue = []; // 아직 다 안 된 번호. 먼저 만들 것이 앞에 온다
  let opening = null;
  let isFirst = false;
  const room = createWorkroom(({ id, isMore }) => !isMore && done(id), busy, shelf);

  async function done(id) {
    queue = queue.filter((other) => other !== id);
    await shelf.saved();
    if (!queue.length) finish(isFirst);
  }

  async function open({ dogs, size, isTouch }) {
    const { baseUrl, file, look } = await firstDog(dogs),
      { meta, a } = file,
      breed = breedOf(meta),
      { nod, earGather } = motionOf(file, breed),
      skin = { pos: a.sPos, nor: a.sNor, bone: a.sBone, wgt: a.sWgt },
      fur = { ...Object.fromEntries(HAIRS.map((name) => [name, a[name]])), n: meta.strands };
    isFirst = baseUrl === dogs[0].baseUrl;
    room({
      type: "dog",
      dog: { meta, reach: breed.reach, skin, fur },
      pose: { nod, earGather, mouth: breed.mouth },
      keeps: { ...roomFor(isTouch).keeps, tables: 0 },
    });
    room({ type: "fit", ...shapeOf(file, breed, size, look) });
    return meta.strands;
  }

  return async function plan({ outfits, isLeaving, ...dog }) {
    let strands;
    try {
      strands = await (opening ??= open(dog));
    } catch {
      return finish(false);
    }
    const doing = queue.slice(0, 1),
      wanted = outfits.map(readOutfit).filter(Boolean).map(({ item, size }) => {
        const key = nameOf(item, size);
        if (!ids.has(key)) {
          const id = ids.size + 1;
          ids.set(key, id);
          queue.push(id);
          room({ type: "make", id, rank: id, key, item, size, from: 0, to: strands, isDressed: false, isLast: true });
        }
        return ids.get(key);
      }),
      stays = new Set([...wanted, ...(isLeaving ? doing : queue)]),
      drops = queue.filter((id) => !stays.has(id));
    queue = [...stays].filter((id) => queue.includes(id));
    if (drops.length) room({ type: "drop", ids: drops });
    queue.forEach((id, rank) => room({ type: "hurry", id, rank }));
    if (!queue.length) done();
  };
}
