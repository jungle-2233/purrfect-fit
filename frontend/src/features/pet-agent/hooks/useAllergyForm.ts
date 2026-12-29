import { useState } from "react";
import { fetchDogProfile, isLoginRequired, saveDogProfile } from "@/entities/pet/api";
import type { AllergyStatus } from "@/entities/pet/types";
import { withAllergy } from "../allergyInput";

/** 알레르기만 프로필에 저장한다. 저장하면 프로필이 바뀌었다는 알림이 가서 대화 화면도 새 정보를 읽는다. */
export function useAllergyForm(onSaved: () => void) {
  const [status, setStatus] = useState<AllergyStatus>("unknown");
  const [allergies, setAllergies] = useState<string[]>([]);
  const [error, setError] = useState<string>();
  const [saveError, setSaveError] = useState<string>();
  const [saving, setSaving] = useState(false);

  function changeAllergies(items: string[]) {
    setAllergies(items);
    setError(undefined);
  }

  async function save() {
    if (saving || status === "unknown") return;
    // '있어요'인데 원료가 없으면 간식 판정에서 빠뜨릴 수 있다.
    const isEmpty = status === "has" && allergies.length === 0;
    setError(isEmpty ? "제외할 원료를 하나 이상 추가해 주세요." : undefined);
    setSaveError(undefined);
    if (isEmpty) return;
    setSaving(true);
    try {
      const latest = await fetchDogProfile();
      if (!latest) throw new Error("저장할 강아지가 없어요.");
      const next = withAllergy(latest, status, allergies);
      if (!next) {
        setSaveError("다른 곳에서 먼저 등록했어요. 새로고침하면 볼 수 있어요.");
        return;
      }
      await saveDogProfile(next, latest);
      onSaved();
    } catch (error) {
      setSaveError(isLoginRequired(error) ? "로그인이 끝났어요. 다시 로그인한 뒤 저장해 주세요." : "저장하지 못했어요. 다시 눌러 주세요.");
    } finally {
      setSaving(false);
    }
  }

  return { status, setStatus, allergies, changeAllergies, error, saveError, saving, save };
}
