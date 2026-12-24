import Link from "next/link";
import type { DogProfile } from "@/entities/pet/types";
import type { Verdict } from "../types";
import { verdictText } from "../verdictText";

const plain = { card: "border-[#8c6456] bg-white", badge: "bg-(--sub)", title: "text-(--brand)" };
const styles: Record<Verdict["status"], typeof plain> = {
  safe: { card: "border-(--chip) bg-(--notice)", badge: "bg-(--brand)", title: "text-(--brand)" },
  has: { card: "border-(--danger) bg-[#f9e4e2]", badge: "bg-(--danger)", title: "text-[#8f2d27]" },
  check: { card: "border-[#c79a4e] bg-[#fff8ec]", badge: "bg-[#814b14]", title: "text-[#814b14]" },
  unknownDog: plain,
  noAllergy: plain,
};

export function VerdictCard({ verdict, dog }: { verdict: Verdict; dog: DogProfile | null }) {
  if (!dog) {
    return (
      <section aria-labelledby="allergy-verdict" className={`rounded-2xl border px-5 py-3.5 ${plain.card}`}>
        <h2 id="allergy-verdict" className="text-lg leading-7 font-bold text-(--brand)">우리 아이가 먹어도 되는지 보려면</h2>
        <p className="mt-1.5 mb-3 text-[13px]">강아지 프로필을 먼저 등록해 주세요.</p>
        <Link href="/dog-profile" className="inline-block rounded-[10px] bg-(--brand) px-4 py-2 text-sm font-bold text-white">
          프로필 등록하기
        </Link>
      </section>
    );
  }

  const { badge, title, body } = verdictText(verdict, dog);
  const style = styles[verdict.status];
  return (
    <section
      aria-labelledby="allergy-verdict"
      className={`flex min-h-[108px] flex-col justify-between gap-3 rounded-2xl border px-5 py-3.5 sm:flex-row ${style.card}`}
    >
      <div className="min-w-0">
        <div className="flex items-start gap-3">
          <span className={`mt-0.5 shrink-0 rounded-full px-2.5 py-1 text-xs font-bold text-white ${style.badge}`}>{badge}</span>
          <h2 id="allergy-verdict" className={`text-lg leading-7 font-bold ${style.title}`}>{title}</h2>
        </div>
        <p className="mt-1.5 text-[13px] leading-[21px] whitespace-pre-line">{body}</p>
      </div>
      {verdict.status === "unknownDog" ? (
        <Link href="/dog-profile" className="shrink-0 self-start rounded-[10px] bg-(--brand) px-4 py-2 text-sm font-bold text-white sm:self-center">
          알레르기 넣기
        </Link>
      ) : (
        <div className="shrink-0 text-xs sm:max-w-32 sm:text-right">
          <p className="mb-1 text-(--sub)">
            {dog.name} 알레르기 · {verdict.status === "noAllergy" ? "없음" : dog.allergies.join(", ")}
          </p>
          <Link href="/dog-profile" className="font-bold text-(--brand)">알레르기 고치기 ›</Link>
        </div>
      )}
    </section>
  );
}
