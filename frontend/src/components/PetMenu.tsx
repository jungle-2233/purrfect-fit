"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { breedName } from "@/entities/pet/breeds";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useMockSession } from "@/entities/session/useMockSession";
import { HeaderMenu } from "./HeaderMenu";
import { PawIcon } from "./icons";

/** isText면 사진 대신 "콩이 프로필"처럼 글자로 보여 준다. */
export function PetMenu({ isText = false }) {
  const { session } = useMockSession();
  const pathname = usePathname();
  const profile = useDogProfile();
  const loginHref =
    pathname && pathname !== "/" && pathname !== "/login" && pathname !== "/signup"
      ? `/login?next=${encodeURIComponent(pathname)}`
      : "/login";

  const registered = profile.status === "ready" ? profile.dog : null;
  const photo = registered?.photoUrl;
  const registeredName = registered?.name ?? {
    loading: "확인 중이에요",
    failed: "프로필을 불러오지 못했어요",
    ready: "등록된 반려견이 없어요",
  }[profile.status];

  return (
    <HeaderMenu
      label={registered ? `${registered.name}, 등록한 반려동물` : "등록한 반려동물"}
      opensRight={isText}
      button={isText ? (
        <span className="flex min-h-9 min-w-0 items-center rounded-full px-3 md:px-4">
          <span className="max-w-24 truncate">{registered?.name ?? "반려동물"}</span>&nbsp;프로필
        </span>
      ) : (
        <>
          <span className="relative flex size-[30px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-soft">
            {photo ? (
              <Image src={photo} alt="" fill unoptimized className="object-cover" />
            ) : (
              <PawIcon className="w-[18px] text-brand" />
            )}
          </span>
          <span className="max-w-24 truncate">{registered?.name ?? "반려동물"}</span>
          <span aria-hidden className="text-[10px] text-foreground-muted">▾</span>
        </>
      )}
    >
      {(close) =>
        session ? (
          <>
            <p className="flex items-center justify-between gap-2 px-3 py-2">
              <span>{registeredName}</span>
              {registered && <span className="text-foreground-muted">{breedName(registered.breed)}</span>}
            </p>
            <Link href="/my-page" onClick={close} className="mt-1 block border-t border-surface-border px-3 pt-2 pb-1 text-center font-bold text-brand hover:underline">
              프로필 관리 ›
            </Link>
          </>
        ) : (
          <Link href={loginHref} onClick={close} className="block w-full rounded-xl px-3 py-2 text-center font-bold text-brand hover:bg-surface-muted">
            로그인하기
          </Link>
        )
      }
    </HeaderMenu>
  );
}
