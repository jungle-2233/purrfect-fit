import type { DogProfile, MockPetProfile } from "@/entities/pet/types";

interface PetProfileCardProps {
  activePet: MockPetProfile;
  /** "내 반려동물"에서 저장한 프로필. 없으면 null */
  savedProfile: DogProfile | null;
}

function formatCm(value: number | null) {
  return value === null ? "미입력" : `${value}cm`;
}

/** "프로필 보기"를 누르면 나오는 요약 */
export function PetProfileCard({ activePet, savedProfile }: PetProfileCardProps) {
  const chestCm = savedProfile ? savedProfile.chestCm : activePet.chestCm;
  const backCm = savedProfile ? savedProfile.backCm : activePet.backLengthCm;
  const neckCm = savedProfile ? savedProfile.neckCm : null;

  return (
    <div className="shadow-pawfit-sm mb-3 rounded-[16px] border border-surface-border bg-surface px-4 py-3 text-xs">
      <p className="font-bold text-foreground">
        {activePet.breed} · {activePet.ageYears}살 · {activePet.weightKg}kg
      </p>
      <p className="mt-1 text-foreground-muted">
        가슴둘레 {formatCm(chestCm)} · 등길이 {formatCm(backCm)} · 목둘레 {formatCm(neckCm)}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {activePet.confirmedAllergens.length > 0 && (
          <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-semibold text-danger">
            제외: {activePet.confirmedAllergens.join(", ")}
          </span>
        )}
        {activePet.preferences.map((pref) => (
          <span key={pref} className="rounded-full bg-safe-soft px-2 py-0.5 text-[11px] font-semibold text-safe">
            선호: {pref}
          </span>
        ))}
        {activePet.missingMeasurements.length > 0 && (
          <span className="rounded-full bg-warn-soft px-2 py-0.5 text-[11px] font-semibold text-warn">
            누락: {activePet.missingMeasurements.join(", ")}
          </span>
        )}
      </div>
    </div>
  );
}
