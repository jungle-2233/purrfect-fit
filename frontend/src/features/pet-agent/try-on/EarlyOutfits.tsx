"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { canMakeEarly } from "@/components/dog-3d/earlyOutfits";
import { whenIdle } from "@/lib/whenIdle";

const DRESSING_ROOM = "/pet-agent"; // 3D 강아지가 나오는 화면
const PRODUCT_PAGE = /^\/products\/([^/]+)$/;
const Nothing = () => null;
// 모든 화면이 무거워지지 않게, 시작할 때 따로 받는다. 배포가 막 끝나 파일이 없어졌으면 미리 만들지 않는다. 그냥 두면 보고 있던 화면이 통째로 오류 화면이 된다.
const EarlyMaker = dynamic(() => import("./EarlyMaker").then((module) => module.EarlyMaker, () => Nothing), { ssr: false });

/** 홈이나 상품 화면을 보는 동안 내 강아지가 입을 옷을 미리 만들어 둔다. 보이는 것은 없고, 화면을 다 띄운 뒤 한가할 때 시작한다. */
export function EarlyOutfits() {
  const pathname = usePathname();
  const isDressingRoom = pathname === DRESSING_ROOM;
  const [isStarted, setIsStarted] = useState(false);

  useEffect(() => {
    if (isStarted || isDressingRoom || !canMakeEarly()) return;
    return whenIdle(() => setIsStarted(true));
  }, [isStarted, isDressingRoom]);

  if (!isStarted) return null;
  return <EarlyMaker isDressingRoom={isDressingRoom} productId={PRODUCT_PAGE.exec(pathname)?.[1] ?? null} />;
}
