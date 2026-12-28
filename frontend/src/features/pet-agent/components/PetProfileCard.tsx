import { breedName } from "@/entities/pet/breeds";
import type { DogProfile } from "@/entities/pet/types";
import { ageOn, toDateString } from "@/lib/date";

interface PetProfileCardProps {
  activePet: DogProfile;
}

function formatCm(value: number | null) {
  return value === null ? "미입력" : `${value}cm`;
}

/** "프로필 보기"를 누르면 나오는 요약 */
export function PetProfileCard({ activePet }: PetProfileCardProps) {
  const { birthDate, weightKg, chestCm, backCm, neckCm, allergyStatus, allergies, preferences } = activePet;
  const profileFacts = [
    breedName(activePet.breed),
    birthDate ? `${ageOn(birthDate, toDateString(new Date()))}살` : null,
    weightKg === null ? null : `${weightKg}kg`,
  ].filter(Boolean);

  return (
    <div className="shadow-pawfit-sm mb-3 rounded-[16px] border border-surface-border bg-surface px-4 py-3 text-xs">
      {profileFacts.length > 0 && <p className="font-bold text-foreground">{profileFacts.join(" · ")}</p>}
      <p className="mt-1 text-foreground-muted">
        가슴둘레 {formatCm(chestCm)} · 등길이 {formatCm(backCm)} · 목둘레 {formatCm(neckCm)}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {allergyStatus === "has" && (
          <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-semibold text-danger">
            알레르기: {allergies.map(({ name }) => name).join(", ")}
          </span>
        )}
        {preferences.like.map((pref) => (
          <span key={pref} className="rounded-full bg-safe-soft px-2 py-0.5 text-[11px] font-semibold text-safe">
            선호: {pref}
          </span>
        ))}
        {preferences.dislike.map((pref) => (
          <span key={pref} className="rounded-full bg-warn-soft px-2 py-0.5 text-[11px] font-semibold text-warn">
            비선호: {pref}
          </span>
        ))}
      </div>
    </div>
  );
}
