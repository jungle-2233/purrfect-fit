"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { breedName } from "@/entities/pet/breeds";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useMockSession } from "@/entities/session/useMockSession";
import { HeaderMenu } from "./HeaderMenu";
import { PawIcon } from "./icons";

// shortcut: 헤더의 강아지는 예시 데이터라 사진이 없다. 강아지 API가 생기면 API가 준 사진만 쓴다.
const DEMO_PHOTOS: Record<string, string> = { "pet-kong": "/figma-1223/kong-avatar.png" };

const item = "w-full cursor-pointer rounded-xl px-3 py-2 hover:bg-surface-muted";

export function PetMenu({ showRegisteredPet = false }) {
  const { session, pets, activePet, selectActivePet } = useMockSession();
  const pathname = usePathname();
  const profile = useDogProfile();
  const registeredPetOnly = showRegisteredPet || pathname === "/" || pathname === "/pet-agent";
  const loginHref =
    pathname && pathname !== "/" && pathname !== "/login" && pathname !== "/signup"
      ? `/login?next=${encodeURIComponent(pathname)}`
      : "/login";

  // shortcut: 예시 강아지와 저장한 프로필을 잇는 번호가 없어 이름으로 맞춘다. 강아지 API가 생기면 하나로 합친다.
  const registered = profile.status === "ready" ? profile.dog : null;
  const saved = registered?.name === activePet?.name ? registered : null;
  const displayedPet = registeredPetOnly ? registered : activePet;
  const photo = registeredPetOnly
    ? registered?.photoUrl
    : activePet && (saved?.photoUrl ?? DEMO_PHOTOS[activePet.petId]);
  const registeredName = registered?.name ?? {
    loading: "확인 중이에요",
    failed: "프로필을 불러오지 못했어요",
    ready: "등록된 반려견이 없어요",
  }[profile.status];

  return (
    <HeaderMenu
      label={registeredPetOnly ? "등록한 반려동물" : activePet ? `${activePet.name}, 반려동물 고르기` : "반려동물 고르기"}
      button={
        <>
          <span className="relative flex size-[30px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-soft">
            {photo ? (
              <Image src={photo} alt="" fill unoptimized className="object-cover" />
            ) : (
              <PawIcon className="w-[18px] text-brand" />
            )}
          </span>
          <span className="max-w-24 truncate">{displayedPet?.name ?? "반려동물"}</span>
          <span aria-hidden className="text-[10px] text-foreground-muted">▾</span>
        </>
      }
    >
      {(close) =>
        session ? (
          <>
            {registeredPetOnly ? (
              <p className="flex items-center justify-between gap-2 px-3 py-2">
                <span>{registeredName}</span>
                {registered && <span className="text-foreground-muted">{breedName(registered.breed)}</span>}
              </p>
            ) : (
              <>
                {pets.map((pet) => (
                  <button
                    key={pet.petId}
                    type="button"
                    aria-pressed={activePet?.petId === pet.petId}
                    onClick={() => {
                      selectActivePet(pet.petId);
                      close();
                    }}
                    className={`${item} flex items-center justify-between text-left aria-pressed:bg-brand-soft/60 aria-pressed:font-bold`}
                  >
                    <span>{pet.name}</span>
                    <span className="text-foreground-muted">{pet.breed}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    selectActivePet(null);
                    close();
                  }}
                  className={`${item} text-left text-foreground-muted`}
                >
                  선택 안 함
                </button>
              </>
            )}
            <Link href="/my-page" onClick={close} className="mt-1 block border-t border-surface-border px-3 pt-2 pb-1 text-center font-bold text-brand hover:underline">
              프로필 관리 ›
            </Link>
          </>
        ) : (
          <Link href={loginHref} onClick={close} className={`${item} block text-center font-bold text-brand`}>
            로그인하고 선택하기
          </Link>
        )
      }
    </HeaderMenu>
  );
}
