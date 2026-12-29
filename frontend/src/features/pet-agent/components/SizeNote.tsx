import Link from "next/link";
import { withParticle } from "@/lib/particle";
import type { SizeText } from "../try-on/sizeText";
import type { HomeProduct } from "../types";

const PARTS: Record<string, string> = { neck_cm: "목둘레", chest_cm: "가슴둘레", back_cm: "등 길이" };

/** 카드에 필요한 값. 목록에서 온 상품에만 check와 missingDogParts가 있다. */
export type WornProduct = Pick<HomeProduct, "productId" | "name" | "price" | "check" | "missingDogParts">;

interface SizeNoteProps {
  worn: WornProduct;
  petName: string | null;
  sizeText?: SizeText | null;
  /** 사이즈표가 없어 입은 크기를 짐작했는지 */
  isGuessed?: boolean;
}

/** 옷 카드의 사이즈 안내 한 줄. 아이 치수가 없는지 상품 치수가 없는지 나누어 알려 준다. */
export function SizeNote({ worn, petName, sizeText, isGuessed }: SizeNoteProps) {
  const pet = petName ?? "우리 아이";
  const missing = (worn.missingDogParts ?? []).map((part) => PARTS[part]).filter(Boolean);
  if (missing.length > 0) {
    return (
      <>
        <Link href="/dog-profile" className="font-semibold text-brand underline underline-offset-3">
          {pet} {withParticle(missing.join(", "), "을", "를")} 넣으면
        </Link>{" "}
        맞는지 알려 드려요
      </>
    );
  }
  if (sizeText?.reason) return sizeText.short;
  if (isGuessed) return "상품 사이즈표가 아직 없어 입은 크기는 예시예요";
  if (worn.check) return worn.check;
  return sizeText ? `${pet}에게 ${sizeText.short}` : null;
}
