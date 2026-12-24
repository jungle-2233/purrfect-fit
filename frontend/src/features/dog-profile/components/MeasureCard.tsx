import type { DogProfileForm, FormErrors, SetField } from "../types";
import { Card, ErrorText, Note } from "@/components/Card";
import { TextField } from "@/components/TextField";

type Props = { form: DogProfileForm; errors: FormErrors; setField: SetField; isNew: boolean };

const parts = [
  { key: "neckCm", label: "목" },
  { key: "chestCm", label: "가슴" },
  { key: "backCm", label: "등" },
] as const;

export function MeasureCard({ form, errors, setField, isNew }: Props) {
  const missing = parts.filter(({ key }) => !form[key].trim());
  // 처음 등록할 때 아직 아무것도 안 적었다면 경고부터 보여 주지 않는다.
  const showsMissing = missing.length > 0 && !(isNew && missing.length === parts.length);

  return (
    <Card title="치수">
      <div className="grid grid-cols-3 gap-[11px]">
        {parts.map(({ key, label }) => (
          <TextField key={key} id={key} label={label} unit="cm" placeholder={showsMissing ? "모름" : ""} value={form[key]} error={errors[key]} onChange={(value) => setField(key, value)} />
        ))}
      </div>
      <div className="mt-2 space-y-1 empty:hidden">
        {parts.map(({ key }) => (
          <ErrorText key={key} id={`${key}-error`}>{errors[key]}</ErrorText>
        ))}
      </div>
      <div className="mt-3 space-y-3">
        {showsMissing && (
          <Note strong>
            {`${missing.map(({ label }) => label).join(", ")} 치수가 비어 있어요. 이대로 저장할 수 있지만,\n옷이 맞는지는 ‘모름’으로 보여 드려요.`}
          </Note>
        )}
        <Note>{"가슴은 앞다리 바로 뒤, 가장 굵은 곳을 재요.\n등은 목 아래부터 꼬리 시작점까지 재요."}</Note>
        {!showsMissing && (
          <p className="text-xs text-(--sub)">모르는 곳은 비워 두고 나중에 넣어도 돼요.</p>
        )}
      </div>
    </Card>
  );
}
