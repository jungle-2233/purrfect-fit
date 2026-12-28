import { numberError } from "@/lib/numberError";
import type { MeasurePart } from "@/entities/product/sizeVerdictText";

export type MeasureInputs = Partial<Record<MeasurePart["cm"], string>>;

/** 적은 치수만 숫자로 바꾼다. 빈칸은 모르는 것이라 그대로 둔다. */
export function readMeasures(inputs: MeasureInputs, parts: MeasurePart[]) {
  const errors: MeasureInputs = {};
  const measures: Partial<Record<MeasurePart["cm"], number>> = {};
  for (const { cm, full } of parts) {
    const text = inputs[cm]?.trim() ?? "";
    const error = numberError(text, `${full}는`);
    if (error) errors[cm] = error;
    else if (text) measures[cm] = Number(text);
  }
  if (Object.keys({ ...errors, ...measures }).length === 0) errors[parts[0].cm] = "치수를 하나 이상 입력해 주세요.";
  return { errors, measures };
}
