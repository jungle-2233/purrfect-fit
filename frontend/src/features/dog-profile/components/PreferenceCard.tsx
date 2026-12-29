import type { DogProfileForm, SetField } from "../types";
import { Card, Note } from "@/components/Card";
import { ChipList } from "@/components/ChipList";

const LIKES = ["부드러운 간식", "가벼운 옷"];
const DISLIKES = ["다리 끼우는 옷", "바스락거리는 소리"];

type Props = { form: DogProfileForm; setField: SetField };

export function PreferenceCard({ form, setField }: Props) {
  return (
    <Card title="취향">
      <h3 className="mb-2 text-[13px] text-(--sub)">좋아해요</h3>
      <ChipList id="likes" itemLabel="좋아하는 것" placeholder="예: 연어 간식" suggestions={LIKES} items={form.likes} onChange={(items) => setField("likes", items)} />
      <h3 className="mt-4 mb-2 text-[13px] text-(--sub)">싫어해요</h3>
      <ChipList id="dislikes" itemLabel="싫어하는 것" placeholder="예: 목이 높은 옷" suggestions={DISLIKES} items={form.dislikes} onChange={(items) => setField("dislikes", items)} />
      <div className="mt-auto pt-4">
        <Note>{"대화에서 말해 준 취향도 여기에 모여요.\n상품을 추천할 때 참고만 해요."}</Note>
      </div>
    </Card>
  );
}
