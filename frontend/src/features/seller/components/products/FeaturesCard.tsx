import { Card } from "@/components/Card";
import { toggleTag } from "../../productForm";
import type { FeatureChoice, ProductChoices } from "../../productTypes";
import { Chip } from "../place/fields";

const STRETCH = [
  { value: true, label: "잘 늘어나요" },
  { value: false, label: "거의 안 늘어나요" },
  { value: null, label: "모르겠어요" },
];

type Props = {
  features: FeatureChoice[];
  conflicts: ProductChoices["conflicts"];
  tags: string[];
  onTags: (tags: string[]) => void;
  /** 옷이 아니면 늘어나는 정도를 묻지 않는다 */
  asksStretch: boolean;
  isStretchy: boolean | null;
  onStretch: (isStretchy: boolean | null) => void;
};

export function FeaturesCard({ features, conflicts, tags, onTags, asksStretch, isStretchy, onStretch }: Props) {
  return (
    <Card title="5. 상품 특징 (선택)">
      <p className="mb-3 text-xs leading-5 text-(--sub)">
        포장이나 상세 설명에서 확인되는 특징만 골라 주세요. 보호자가 검색하거나 AI가 상품을 추천할 때 써요.
      </p>
      <div role="group" aria-label="상품 특징" className="flex flex-wrap gap-2">
        {features.map(({ code, name }) => (
          <Chip key={code} isOn={tags.includes(code)} onClick={() => onTags(toggleTag(tags, code, conflicts))}>{name}</Chip>
        ))}
      </div>
      {asksStretch && (
        <fieldset className="mt-4">
          <legend className="mb-2 text-sm font-bold">잘 늘어나는 옷인가요?</legend>
          <div className="flex flex-wrap gap-2">
            {STRETCH.map(({ value, label }) => (
              <Chip key={label} isOn={isStretchy === value} onClick={() => onStretch(value)}>{label}</Chip>
            ))}
          </div>
        </fieldset>
      )}
    </Card>
  );
}
