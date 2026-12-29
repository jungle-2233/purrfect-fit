import Image from "next/image";
import Link from "next/link";
import { breedName } from "@/entities/pet/breeds";
import type { DogProfile } from "@/entities/pet/types";
import type { useDogProfile } from "@/entities/pet/useDogProfile";
import { PawIcon, UserIcon } from "./icons";

/** 헤더에 보여 주는 동그란 아이 얼굴. 사진이 없으면 발바닥 */
export function PetFace({ photo }: { photo?: string | null }) {
  return (
    <span className="relative flex size-[30px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-soft">
      {photo ? <Image src={photo} alt="" fill unoptimized className="object-cover" /> : <PawIcon className="w-[18px] text-brand" />}
    </span>
  );
}

/** 마이페이지 버튼의 모양: 아이 얼굴과 이름. 등록한 아이가 없으면 "마이페이지". 휴대폰에서는 얼굴만 보인다. */
export function PetTrigger({ dog }: { dog: DogProfile | null }) {
  return (
    <span className="flex items-center gap-2">
      {dog ? <PetFace photo={dog.photoUrl} /> : <UserIcon className="size-[22px] text-brand md:hidden" />}
      <span className="max-w-24 truncate max-md:hidden">{dog?.name ?? "마이페이지"}</span>
    </span>
  );
}

/** 마이페이지 메뉴 맨 위 칸: 아이를 알려 주고 프로필 수정이나 등록으로 보낸다. */
export function PetRow({ profile, onPick }: { profile: ReturnType<typeof useDogProfile>; onPick: () => void }) {
  if (profile.status === "loading") return null;
  if (profile.status === "failed") return <p className="px-3 py-2.5 text-[13px] text-foreground-muted">아이 정보를 불러오지 못했어요</p>;

  const { dog } = profile;
  const info = dog && [breedName(dog.breed), dog.weightKg !== null && `${dog.weightKg}kg`].filter(Boolean).join(" · ");
  return (
    <Link href="/dog-profile" onClick={onPick} className="mb-2 flex items-center gap-2.5 rounded-xl bg-personalized px-3 py-2.5 hover:bg-surface-muted">
      <PetFace photo={dog?.photoUrl} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold">{dog?.name ?? "등록한 아이가 없어요"}</span>
        {info && <span className="block truncate text-[13px] text-foreground-muted">{info}</span>}
      </span>
      <span className="shrink-0 text-[13px] font-bold text-brand">{dog ? "프로필 수정" : "등록"} ›</span>
    </Link>
  );
}
