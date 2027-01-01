import Link from "next/link";
import { FRONT_PHOTO_ID } from "@/components/pet-photos/PetPhotoSlot";
import { failureText, needsNewPhoto } from "@/entities/pet/petModelText";
import { PhotoDog, type DogPicture } from "./PhotoDog";

interface FailedDogProps extends DogPicture {
  /** usePetModel의 failure */
  failure: string;
  onRetry: () => void;
}

const ACTION = "inline-flex min-h-8 items-center font-bold text-brand hover:underline";

/** 사진으로 3D를 만들지 못했을 때. 다른 강아지를 대신 보여주지 않고 내 강아지의 사진과 까닭을 보여준다. 부모 크기를 꽉 채운다. */
export function FailedDog({ sticker, photo, failure, onRetry }: FailedDogProps) {
  return (
    <div className="relative size-full">
      <PhotoDog sticker={sticker} photo={photo} />
      {/* 칸이 좁아 두 줄이 되면 강아지 발을 가리지 않고 칸 아래로 나간다 */}
      <div className="pointer-events-none absolute inset-x-0 top-[88%] flex justify-center">
        <div role="status" className="shadow-pawfit-sm pointer-events-auto flex flex-wrap items-center justify-center gap-x-2.5 rounded-[18px] bg-white px-[14px] py-[2px] text-center text-[13px] leading-[1.4] break-keep text-foreground-muted">
          {failureText(failure)}
          {needsNewPhoto(failure)
            ? <Link href={`/dog-profile#${FRONT_PHOTO_ID}`} className={ACTION}>사진 바꾸기</Link>
            : <button type="button" onClick={onRetry} className={ACTION}>다시 시도</button>}
        </div>
      </div>
    </div>
  );
}
