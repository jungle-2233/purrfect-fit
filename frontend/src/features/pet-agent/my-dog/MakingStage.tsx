import { EmptyFloor } from "@/components/dog-3d/EmptyFloor";
import { PhotoDog } from "@/components/dog-3d/PhotoDog";

/** 3D를 만드는 동안 강아지 자리에 보여주는 받침대와 안내. photo를 넘기면 받침 위에 세운다. */
export function MakingStage({ message, photo = null }: { message: string | null; photo?: string | null }) {
  return (
    <div className="relative size-full">
      {photo ? <PhotoDog sticker={null} photo={photo} /> : <EmptyFloor />}
      {message && (
        <p role="status" className="shadow-pawfit-sm absolute bottom-[12px] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-[15px] bg-white/60 px-[13px] py-[5px] text-[12px] font-medium text-foreground-muted backdrop-blur-sm">
          {message}
        </p>
      )}
    </div>
  );
}
