import type { DogProfileForm, FormErrors, SetField } from "../types";
import { AllergyFields } from "@/components/AllergyFields";
import { Card } from "@/components/Card";

type Props = { form: DogProfileForm; errors: FormErrors; setField: SetField };

export function AllergyCard({ form, errors, setField }: Props) {
  return (
    <Card title="알레르기">
      <AllergyFields
        status={form.allergyStatus}
        allergies={form.allergies}
        error={errors.allergies}
        onStatusChange={(value) => setField("allergyStatus", value)}
        onAllergiesChange={(items) => setField("allergies", items)}
      />
    </Card>
  );
}
