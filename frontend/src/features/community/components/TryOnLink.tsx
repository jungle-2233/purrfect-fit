import Link from "next/link";
import { useEffect, useState } from "react";
import { fetchClothStatus } from "@/components/dog-3d/productClothes";

type Props = { productId: string; name: string; onLeave: () => void };

/** 친구가 입은 옷을 펫 에이전트에서 우리 아이에게 입혀 보는 버튼. 3D 옷이 있는 상품에만 나온다. */
export function TryOnLink({ productId, name, onLeave }: Props) {
  const [canWear, setCanWear] = useState(false);

  useEffect(() => {
    let ignore = false;
    void fetchClothStatus(productId).then((status) => { if (!ignore) setCanWear(status === "ready"); });
    return () => { ignore = true; };
  }, [productId]);

  if (!canWear) return null;
  return (
    <Link href={`/pet-agent?wear=${encodeURIComponent(productId)}`} onClick={onLeave} aria-label={`${name} 입혀보기`} className="flex min-h-11 shrink-0 items-center rounded-[14px] bg-brand px-4 text-[14px] font-bold text-white hover:bg-brand-hover">입혀보기</Link>
  );
}
