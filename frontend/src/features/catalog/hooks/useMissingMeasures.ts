import { useState } from "react";
import { useConfirm } from "@/components/useConfirm";
import { fetchDogProfile, isLoginRequired, saveDogProfile } from "@/entities/pet/api";
import { hugeNumbers } from "@/entities/pet/numberFields";
import { type MeasureInputs, readMeasures } from "../missingMeasures";
import type { MeasurePart } from "@/entities/product/sizeVerdictText";

export const inputId = (cm: MeasurePart["cm"]) => `missing-${cm}`;

/** 빠진 치수를 프로필에 저장한다. 저장하면 프로필이 바뀌었다는 알림이 가서 판정도 다시 한다. */
export function useMissingMeasures(parts: MeasurePart[], onSaved: () => void) {
  const [inputs, setInputs] = useState<MeasureInputs>({});
  const [errors, setErrors] = useState<MeasureInputs>({});
  const [saveError, setSaveError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const { confirm, dialog } = useConfirm();

  function setInput(cm: MeasurePart["cm"], value: string) {
    setInputs((current) => ({ ...current, [cm]: value }));
    setErrors((current) => ({ ...current, [cm]: undefined }));
  }

  async function save() {
    if (saving) return;
    const { errors: found, measures } = readMeasures(inputs, parts);
    setErrors(found);
    setSaveError(undefined);
    const wrong = parts.find(({ cm }) => found[cm]);
    if (wrong) {
      document.getElementById(inputId(wrong.cm))?.focus();
      return;
    }
    // 빠진 치수만 받으므로 비교할 저장값이 없다.
    const huge = hugeNumbers(measures, null);
    if (huge.length > 0 && !(await confirm(`${huge.join(", ")}가 맞나요?`, "네, 저장할게요"))) return;
    setSaving(true);
    try {
      // 다른 탭에서 고친 프로필을 덮어쓰지 않게 저장하기 직전에 다시 읽는다.
      const latest = await fetchDogProfile();
      if (!latest) throw new Error("저장할 강아지가 없어요.");
      await saveDogProfile({ ...latest, ...measures }, latest);
      onSaved();
    } catch (error) {
      setSaveError(isLoginRequired(error) ? "로그인이 끝났어요. 다시 로그인한 뒤 저장해 주세요." : "저장하지 못했어요. 다시 눌러 주세요.");
    } finally {
      setSaving(false);
    }
  }

  return { inputs, errors, saveError, saving, setInput, save, dialog };
}
