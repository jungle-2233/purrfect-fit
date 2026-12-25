import Link from "next/link";
import type { DogProfile } from "@/entities/pet/types";
import type { Verdict } from "../types";
import { verdictText } from "../verdictText";

const plain = { card: "border-surface-border bg-white", badge: "bg-foreground-muted", title: "text-brand" };
const styles: Record<Verdict["status"], typeof plain> = {
  safe: { card: "border-safe/20 bg-safe-soft", badge: "bg-safe", title: "text-safe" },
  has: { card: "border-danger/40 bg-danger-soft", badge: "bg-danger", title: "text-danger" },
  check: { card: "border-warn/40 bg-warn-soft", badge: "bg-warn", title: "text-warn" },
  unknownDog: plain,
  noAllergy: plain,
};

export function VerdictCard({ verdict, dog, loginHref }: { verdict: Verdict; dog: DogProfile | null; loginHref: string | null }) {
  if (!dog) {
    return (
      <section aria-labelledby="allergy-verdict" className={`rounded-2xl border px-5 py-3.5 ${plain.card}`}>
        <h2 id="allergy-verdict" className="text-lg leading-7 font-bold text-brand">우리 아이가 먹어도 되는지 보려면</h2>
        <p className="mt-1.5 mb-3 text-[13px]">{loginHref ? "로그인하면 아이 프로필의 알레르기로 확인해 드려요." : "아이 프로필을 먼저 등록해 주세요."}</p>
        <Link href={loginHref ?? "/dog-profile"} className="inline-block rounded-[10px] bg-brand px-4 py-2 text-sm font-bold text-white">
          {loginHref ? "로그인하기" : "프로필 등록하기"}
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
        <p className="mt-1.5 text-xs text-foreground-muted">화면 확인용 예시 원료로 판정했어요. 먹이기 전에 포장지를 꼭 확인해 주세요.</p>
      </div>
      {verdict.status === "unknownDog" ? (
        <Link href="/dog-profile" className="shrink-0 self-start rounded-[10px] bg-brand px-4 py-2 text-sm font-bold text-white sm:self-center">
          알레르기 넣기
        </Link>
      ) : (
        <div className="shrink-0 text-xs sm:max-w-32 sm:text-right">
          <p className="mb-1 text-foreground-muted">
            {dog.name} 알레르기 · {verdict.status === "noAllergy" ? "없음" : dog.allergies.join(", ")}
          </p>
          <Link href="/dog-profile" className="font-bold text-brand">알레르기 고치기 ›</Link>
        </div>
      )}
    </section>
  );
}
