import { blobToDataUrl } from "@/lib/photo";
import { fetchDogProfile } from "./api";
import type { PetImage } from "./types";
import { isDataUrl, photoPathOf } from "./uploadedPhotos";

const TIMEOUT_MS = 30_000;

/** 화면에 띄우며 저장된 사진에는 다른 주소에서 읽어도 된다는 표시가 없을 수 있어, 저장된 것을 쓰지 않고 새로 받는다. */
async function download({ angle, imageUrl }: PetImage): Promise<PetImage> {
  const response = await fetch(imageUrl, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`사진을 받지 못했어요. (${response.status})`);
  return { angle, imageUrl: await blobToDataUrl(await response.blob()) };
}

/** 사진 읽는 서버는 data URL만 받는다. 서버에 있는 사진은 내려받아 바꾸고, 주소가 만료됐으면 강아지를 다시 조회한다. */
export async function toDataUrls(images: PetImage[]): Promise<PetImage[]> {
  const load = (list: PetImage[]) => Promise.all(list.map((image) => (isDataUrl(image.imageUrl) ? image : download(image))));
  try {
    return await load(images);
  } catch {
    const fresh = (await fetchDogProfile())?.images ?? [];
    return load(
      images.map((image) => {
        if (isDataUrl(image.imageUrl)) return image;
        const same = fresh.find(({ imageUrl }) => photoPathOf(imageUrl) === photoPathOf(image.imageUrl));
        if (!same) throw new Error("그 사이 사진이 바뀌었어요.");
        return { ...image, imageUrl: same.imageUrl };
      }),
    );
  }
}
