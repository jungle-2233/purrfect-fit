import Image from "next/image";
import { FRONT_PHOTO_ID } from "@/components/pet-photos/PetPhotoSlot";
import { breedName } from "@/entities/pet/breeds";
import { imageUrlOf } from "@/entities/pet/images";
import { genderOptions, neuterStatusOptions } from "../basicInfoOptions";
import { focusField } from "../focusField";
import { missingInfo } from "../profileForm";
import type { DogProfileForm } from "../types";
import { measureFields } from "./MeasureCard";

function ageText({ ageMode, birthDate, age, ageUnit }: DogProfileForm): string {
  if (ageMode === "birthDate") return birthDate && `${birthDate.replaceAll("-", ".")} 생일`;
  return age.trim() && `약 ${age.trim()}${ageUnit === "month" ? "개월" : "살"}`;
}

/** 입력 중인 값을 한눈에 보여 주고, 빠진 정보를 넣는 칸으로 보낸다. */
export function ProfileSummary({ form }: { form: DogProfileForm }) {
  const name = form.name.trim() || "우리 아이";
  const photo = imageUrlOf(form.images, "front");
  const missing = missingInfo(form);

  return (
    <section aria-label="한눈에 보기" className="flex flex-col overflow-hidden rounded-2xl border border-(--line) bg-white sm:flex-row">
      <div className="relative h-60 shrink-0 bg-[#ebd3c3] sm:h-auto sm:min-h-[264px] sm:w-60">
        {photo ? (
          <Image src={photo} alt={`${name} 사진`} fill unoptimized className="object-cover" />
        ) : (
          <Image src="/figma-1223/kong-front.png" alt="" fill sizes="240px" className="object-contain p-5" />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-5 p-6">
        <div>
          <h2 className="text-[28px] leading-9 font-black wrap-anywhere">{name}</h2>
          <p className="mt-0.5 text-[15px] text-(--sub)">
            {`${breedName(form.breed || null) ?? "견종 모름"} · ${ageText(form) || "나이 모름"}`}
          </p>
          <p className="mt-0.5 text-[15px] text-(--sub)">
            성별 {genderOptions.find(({ value }) => value === form.gender)?.label ?? "모름"}
            {" · 중성화 "}
            {neuterStatusOptions.find(({ value }) => value === form.neuterStatus)?.label ?? "모름"}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {measureFields.map(({ key, label, unit }) => (
            <div key={key} className="min-w-0">
              <dt className="text-[13px] text-(--sub)">{label}</dt>
              <dd className="mt-0.5 text-xl font-bold wrap-anywhere">{form[key].trim() ? `${form[key].trim()}${unit}` : "모름"}</dd>
            </div>
          ))}
        </dl>
        {missing.length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-bold">이것도 알려 주세요</h3>
            <ul className="grid gap-2 md:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
              {missing.map(({ field, label, reason }) => (
                <li key={field}>
                  <button
                    type="button"
                    onClick={() => focusField(field === "images" ? FRONT_PHOTO_ID : field)}
                    className="h-full w-full cursor-pointer rounded-xl bg-(--notice) px-3.5 py-2.5 text-left hover:bg-(--chip)"
                  >
                    <span className="block text-sm font-bold text-(--brand)">{label} 넣기 ›</span>
                    <span className="block text-[13px] text-(--sub)">{reason}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
