import Link from "next/link";
import { usedExampleIngredients } from "../productInfo";
import { useSnackVerdicts } from "@/entities/product/useSnackVerdicts";
import type { ProductSnackVerdict } from "@/entities/product/snackVerdict";
import type { MemberDog } from "../types";
import { verdictText } from "@/entities/product/snackVerdictText";

const plain = { card: "border-surface-border bg-white", badge: "bg-foreground-muted", title: "text-brand" };
const styles: Record<ProductSnackVerdict["verdict"], typeof plain> = {
  safe: { card: "border-safe/20 bg-safe-soft", badge: "bg-safe", title: "text-safe" },
  has: { card: "border-danger/40 bg-danger-soft", badge: "bg-danger", title: "text-danger" },
  unknown: { card: "border-warn/40 bg-warn-soft", badge: "bg-warn", title: "text-warn" },
};

function Verdict({ productId, dog }: { productId: string; dog: MemberDog }) {
  const verdict = useSnackVerdicts(dog, [productId])?.[productId];
  if (!verdict) return <p role="status" className="text-sm">알레르기 원료를 확인하는 중이에요.</p>;
  if (verdict === "failed") return <p role="alert" className="text-sm text-danger">알레르기 판정을 불러오지 못했어요. 새로고침해 주세요.</p>;

  const { badge, title, body } = verdictText(verdict, dog);
  const needsAllergy = verdict.reason === "pet_allergy_unknown";
  const style = needsAllergy || dog.allergyStatus === "none" ? plain : styles[verdict.verdict];
  const example = usedExampleIngredients({ [productId]: verdict }, dog);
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
        <p className="mt-1.5 text-xs text-foreground-muted">{example && "화면 확인용 예시 원료로 판정했어요. "}먹이기 전에 포장지를 꼭 확인해 주세요.</p>
      </div>
      {needsAllergy ? (
        <Link href="/dog-profile" className="shrink-0 self-start rounded-[10px] bg-brand px-4 py-2 text-sm font-bold text-white sm:self-center">
          알레르기 넣기
        </Link>
      ) : (
        <div className="shrink-0 text-xs sm:max-w-32 sm:text-right">
          <p className="mb-1 text-foreground-muted">
            {dog.name} 알레르기 · {dog.allergyStatus === "none" ? "없음" : dog.allergies.join(", ")}
          </p>
          <Link href="/dog-profile" className="font-bold text-brand">알레르기 고치기 ›</Link>
        </div>
      )}
    </section>
  );
}

/** 먹는 상품에만 쓴다. 다른 상품은 판정 API가 422로 답한다. */
export function VerdictCard({ productId, dog, loggedIn, recommendedPetId }: {
  productId: string; dog: MemberDog | null; loggedIn: boolean; recommendedPetId?: string;
}) {
  if (dog) return <Verdict productId={productId} dog={dog} />;
  const productPath = `/products/${productId}`;
  const next = recommendedPetId ? `${productPath}?${new URLSearchParams({ petId: recommendedPetId })}` : productPath;
  return (
    <section aria-labelledby="allergy-verdict" className={`rounded-2xl border px-5 py-3.5 ${plain.card}`}>
      <h2 id="allergy-verdict" className="text-lg leading-7 font-bold text-brand">우리 아이가 먹어도 되는지 보려면</h2>
      <p className="mt-1.5 mb-3 text-[13px]">{loggedIn ? "아이 프로필을 먼저 등록해 주세요." : "로그인하면 아이 프로필의 알레르기로 확인해 드려요."}</p>
      <Link href={loggedIn ? "/dog-profile" : `/login?${new URLSearchParams({ next })}`} className="inline-block rounded-[10px] bg-brand px-4 py-2 text-sm font-bold text-white">
        {loggedIn ? "프로필 등록하기" : "로그인하기"}
      </Link>
    </section>
  );
}
