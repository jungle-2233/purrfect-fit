import Link from "next/link";
import type { DogProfile } from "@/entities/pet/types";
import { toStandards } from "../profileSummary";

export function StandardCards({ dog }: { dog: DogProfile }) {
  return (
    <section aria-labelledby="standards-title" className="rounded-2xl border border-(--line) bg-white px-6 py-5">
      <div className="mb-4 flex flex-wrap items-center gap-x-3">
        <h2 id="standards-title" className="text-lg font-bold wrap-anywhere">{dog.name}에게 맞춰 고르는 기준</h2>
        <p className="text-[13px] text-(--sub)">프로필에 넣은 정보로 판단해요</p>
      </div>
      <ul className="grid gap-4 md:grid-cols-3">
        {toStandards(dog).map(({ title, state, value, description, action }) => (
          <li key={title} className={`flex min-w-0 flex-col gap-2 rounded-[14px] border bg-(--field) p-4 ${action ? "border-[#8c6456]" : "border-(--line)"}`}>
            <div className="flex justify-between gap-2 font-bold text-(--sub)">
              <h3 className="text-[13px]">{title}</h3>
              <span className={`text-xs ${action ? "text-[#8c6456]" : ""}`}>{state}</span>
            </div>
            <p className="font-bold break-words">{value}</p>
            <p className="text-[13px] text-(--sub)">{description}</p>
            {action && (
              <Link href={action.href} className="self-start text-[13px] font-bold text-(--brand)">{action.label} ›</Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
