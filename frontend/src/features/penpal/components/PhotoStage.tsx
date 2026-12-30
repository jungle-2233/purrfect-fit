import { AssetImage } from "@/components/AssetImage";
import { EmptyFloor } from "@/components/dog-3d/EmptyFloor";
import type { PenpalDog } from "../types";

/** 무대에 올린 상대 강아지의 사진. 상대의 3D를 서버에 저장하게 되면 3D가 없을 때만 쓴다. isSmall이면 휴대폰에서 낮게 그려 아래 입력칸이 함께 보이게 한다. */
export function PhotoStage({ dog, isSmall = false }: { dog: PenpalDog; isSmall?: boolean }) {
  return (
    <div className={`relative w-full max-w-[420px] lg:h-[380px] ${isSmall ? "h-[150px]" : "h-[250px]"}`}>
      <EmptyFloor />
      <AssetImage
        key={dog.petId}
        src={dog.imageUrl ?? ""}
        alt={`${dog.name} 사진`}
        loading="eager"
        className="shadow-pawfit absolute bottom-[21%] left-1/2 aspect-[4/5] h-[70%] -translate-x-1/2 rounded-[22px] border-[6px] border-white bg-brand-soft object-cover transition-opacity duration-300 starting:opacity-0 motion-reduce:transition-none lg:border-8"
      />
    </div>
  );
}
