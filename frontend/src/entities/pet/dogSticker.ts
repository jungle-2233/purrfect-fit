import { blobToDataUrl } from "@/lib/photo";
import { fetchOrBusy, untilTaken } from "./busy";
import { MAKER_URL } from "./customDog";
import { toDataUrls } from "./photoData";
import { photoKeyOf } from "./petModel";
import type { PetImage } from "./types";
import { toOriginals } from "./uploadedPhotos";

const TIMEOUT_MS = 60_000;
/** 서버가 쓰는 방향. 뒷모습과 배 사진은 보내지 않는다. */
const ANGLES: PetImage["angle"][] = ["front", "left", "right"];

// 화면을 옮겨 다녀도 다시 받지 않게 마지막 사진의 그림 하나만 기억한다.
type Work = { key: string; picture: Promise<string | null>; /** 이 그림을 기다리는 화면 수 */ screens: number };
let latest: Work | null = null;

/** 사람이 몰려 서버가 바쁘면 isStopped가 될 때까지 다시 부탁한다. */
async function request(images: PetImage[], isStopped: () => boolean): Promise<string | null> {
  try {
    const photos = await toDataUrls(images);
    const body = JSON.stringify({ images: photos.map(({ angle, imageUrl }) => ({ angle, imageUrl })) });
    const ask = () =>
      fetchOrBusy(`${MAKER_URL}/sticker`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    const response = await untilTaken(ask, isStopped);
    if (!response) return null;
    if (!response.ok) throw new Error(`사진에서 강아지를 오려 내지 못했어요. (${response.status})`);
    return await blobToDataUrl(await response.blob());
  } catch (error) {
    console.warn("오려 낸 사진 대신 올린 사진을 보여줘요.", error);
    return null;
  }
}

function start(key: string, photos: PetImage[]): Work {
  const work: Work = {
    key,
    screens: 0,
    // 그사이 3D가 다 됐거나 화면을 닫았으면 더 부탁하지 않는다
    picture: request(photos, () => work.screens === 0).then((picture) => {
      if (picture === null && latest === work) latest = null; // 실패는 기억하지 않고 다음에 다시 해 본다
      return picture;
    }),
  };
  return work;
}

/**
 * 사진에서 강아지만 오려 흰 테두리를 두른 그림(data URL)을 만들어 onPicture에 넘긴다. 3D를 만드는 동안과 만들지 못했을 때 보여준다. 오려 내지 못하면 null이다.
 * 돌려주는 함수를 부르면 그만 기다린다.
 */
export function watchDogSticker(images: PetImage[], onPicture: (picture: string | null) => void): () => void {
  const photos = toOriginals(images.filter(({ angle }) => ANGLES.includes(angle)));
  const key = photoKeyOf(photos);
  if (photos.length > 0 && latest?.key !== key) latest = start(key, photos);
  const work = photos.length > 0 ? latest : null;
  let isStopped = false;
  if (work) work.screens += 1;
  void (work?.picture ?? Promise.resolve(null)).then((picture) => {
    if (!isStopped) onPicture(picture);
  });
  return () => {
    if (work && !isStopped) work.screens -= 1;
    isStopped = true;
  };
}
