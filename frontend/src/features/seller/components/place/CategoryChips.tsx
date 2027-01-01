import type { ServiceType } from "../../placeTypes";
import { Chip } from "./fields";

const CATEGORIES: { value: ServiceType; label: string }[] = [
  { value: "grooming", label: "미용실" },
  { value: "hotel", label: "호텔" },
];

type Props = { value: ServiceType[]; onChange: (value: ServiceType[]) => void };

export function CategoryChips({ value, onChange }: Props) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-xs text-(--sub)">업종 (하나만 고를 수 있어요)</legend>
      <div className="flex gap-2">
        {CATEGORIES.map((category) => (
          <Chip key={category.value} isOn={value.includes(category.value)} onClick={() => onChange([category.value])}>
            {category.label}
          </Chip>
        ))}
      </div>
    </fieldset>
  );
}
