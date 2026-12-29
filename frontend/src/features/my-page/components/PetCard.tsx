import Image from "next/image";
import Link from "next/link";
import { PawIcon } from "@/components/icons";
import type { DogProfile } from "@/entities/pet/types";
import { toDateString } from "@/lib/date";
import { basicInfo, preferenceTexts } from "../profileSummary";

const chip = "rounded-full px-3 py-1.5 text-[13px] font-bold";

export function PetCard({ dog }: { dog: DogProfile }) {
  return (
    <section aria-label="아이 소개" className="flex flex-wrap items-center gap-5 rounded-2xl border border-(--line) bg-white px-6 py-5">
      <div className="relative flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-(--notice)">
        {dog.photoUrl ? (
          <Image src={dog.photoUrl} alt={`${dog.name} 사진`} fill unoptimized className="object-cover" />
        ) : (
          <PawIcon className="w-9 text-(--brand)" />
        )}
      </div>
      <div className="min-w-0 flex-1 basis-60">
        <div className="flex flex-wrap items-center gap-x-3">
          <h2 className="text-2xl font-bold wrap-anywhere">{dog.name}</h2>
          <p className="text-sm text-(--sub)">{basicInfo(dog, toDateString(new Date()))}</p>
        </div>
        <ul className="mt-2.5 flex flex-wrap gap-2">
          {dog.allergyStatus === "unknown" && (
            <li className={`${chip} border border-(--line) text-(--sub)`}>알레르기 아직 몰라요</li>
          )}
          {dog.allergies.map(({ name }) => (
            <li key={name} className={`${chip} bg-(--brand) text-white`}>{name} 제외</li>
          ))}
          {preferenceTexts(dog.preferences).map((text) => (
            <li key={text} className={`${chip} bg-(--chip) text-(--brand)`}>{text}</li>
          ))}
        </ul>
      </div>
      <Link href="/dog-profile" className="rounded-[14px] border border-(--brand) px-5 py-2.5 text-sm font-bold">
        프로필 수정 ›
      </Link>
    </section>
  );
}
