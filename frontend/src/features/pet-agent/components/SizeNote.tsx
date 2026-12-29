import Link from "next/link";
import { withParticle } from "@/lib/particle";
import { sizeEstimateText } from "@/entities/product/sizeEstimateText";
import { sizeNote } from "../try-on/sizeText";

type SizeNoteProps = Omit<Parameters<typeof sizeNote>[0], "pet"> & { petName: string | null };

/** 옷 카드의 사이즈 안내 한 줄. 추천하지 못하면 우리 아이 치수가 없는지, 옷 정보가 없는지 나누어 알려 준다. */
export function SizeNote({ petName, ...rest }: SizeNoteProps) {
  const pet = petName ?? "우리 아이";
  const estimate = rest.verdict && sizeEstimateText(rest.verdict);
  if (estimate) return `${estimate.size} · ${estimate.reason}`;
  const note = sizeNote({ ...rest, pet });
  if (note === null || typeof note === "string") return note;
  return (
    <>
      <Link href="/dog-profile" className="font-semibold text-brand underline underline-offset-3">
        {pet} {withParticle(note.dogParts.join(", "), "을", "를")} 넣으면
      </Link>{" "}
      맞는지 알려 드려요
    </>
  );
}
