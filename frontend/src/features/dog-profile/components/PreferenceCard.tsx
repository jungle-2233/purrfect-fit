import type { DogProfileForm, SetField } from "../types";
import { Card, Note } from "@/components/Card";
import { ChipList } from "./ChipList";

const suggestions = ["부드러운 간식을 좋아함", "다리 끼우는 옷을 싫어함", "가벼운 옷을 좋아함"];

type Props = { form: DogProfileForm; setField: SetField };

export function PreferenceCard({ form, setField }: Props) {
  return (
    <Card title="취향">
      <ChipList id="preferences" itemLabel="취향" placeholder="예: 바스락거리는 옷을 싫어함" suggestions={suggestions} items={form.preferences} onChange={(items) => setField("preferences", items)} />
      <div className="mt-auto pt-4">
        <Note>{"대화에서 말해 준 취향도 여기에 모여요.\n상품을 추천할 때 참고만 해요."}</Note>
      </div>
    </Card>
  );
}
