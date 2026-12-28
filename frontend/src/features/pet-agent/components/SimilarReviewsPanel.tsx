import type { DogProfile } from "@/entities/pet/types";
import type { useDogProfile } from "@/entities/pet/useDogProfile";
import { useProductReviews } from "@/entities/review/useProductReviews";
import { similarReviews } from "../similarReviews";

function Summary({ productId, dog }: { productId: string; dog: DogProfile }) {
  const { title, role, rows, closeFit, hasExample } = similarReviews(dog, useProductReviews(productId, dog.petId));
  return (
    <>
      <p role={role} className={rows.length > 0 ? "mt-3 font-bold" : "mt-3 text-foreground-muted"}>{title}</p>
      {rows.length > 0 && (
        <dl className="mt-2 flex flex-wrap gap-2">
          {rows.map(({ label, count }) => (
            <div key={label} className="flex gap-1.5 rounded-xl bg-brand-soft px-2.5 py-1 text-xs text-brand">
              <dt>{label}</dt>
              <dd className="font-bold">{count}마리</dd>
            </div>
          ))}
        </dl>
      )}
      {closeFit && <p className="mt-3 text-[13px]">{closeFit}</p>}
      {/* 예시 후기로 센 숫자를 실제 후기의 숫자로 읽지 않게 알린다. */}
      {hasExample && <p className="mt-2 text-xs text-foreground-muted">예시 데이터 포함</p>}
    </>
  );
}

export function SimilarReviewsPanel({ productId, profile }: { productId: string; profile: ReturnType<typeof useDogProfile> }) {
  const dog = profile.status === "ready" ? profile.dog : null;
  // 아이나 비교에 쓰는 값이 바뀌면 앞 결과를 버리고 다시 읽는다.
  if (dog) return <Summary key={[dog.petId, dog.breed, dog.weightKg, dog.chestCm].join("/")} productId={productId} dog={dog} />;
  const text = profile.status === "loading" ? "우리 아이 정보를 확인하는 중이에요."
    : profile.status === "failed" ? "아이 프로필을 불러오지 못했어요. 새로고침해 주세요."
      : `${profile.needsLogin ? "로그인하면" : "아이 프로필을 등록하면"} 비슷한 아이의 후기를 모아 드려요.`;
  return <p className="mt-3 text-foreground-muted">{text}</p>;
}
