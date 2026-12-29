import type { AllergyStatus } from "@/entities/pet/types";
import { ErrorText, Note } from "./Card";
import { ChipList } from "./ChipList";
import { SegmentedControl } from "./SegmentedControl";

// 알레르기 판정이 아는 이름만 넣는다. 모르는 이름은 모든 간식이 '미확인'이 된다.
const suggestions = ["닭", "소고기", "우유", "밀", "연어"];

const notes = {
  unknown: "알레르기를 아직 모르면 간식을 ‘안전’이라고 하지 않아요.\n알게 되면 언제든 바꿀 수 있어요.",
  none: "알레르기가 생기면 언제든 바꿀 수 있어요.",
  has: "닭고기, 치킨처럼 다르게 적힌 원료도 함께 찾아요.\n‘가금류’처럼 닭인지 알 수 없으면\n안전하다고 하지 않고 ‘미확인’으로 알려 드려요.",
};

type Props = {
  status: AllergyStatus;
  allergies: string[];
  error?: string;
  onStatusChange: (status: AllergyStatus) => void;
  onAllergiesChange: (allergies: string[]) => void;
};

/** 알레르기 여부와 제외할 원료를 고르는 칸. 아이 프로필과 펫 에이전트의 등록 창이 함께 쓴다. */
export function AllergyFields({ status, allergies, error, onStatusChange, onAllergiesChange }: Props) {
  return (
    <>
      <SegmentedControl
        name="allergyStatus"
        label="알레르기 여부"
        value={status}
        onChange={onStatusChange}
        options={[
          { value: "unknown", label: "아직 몰라요" },
          { value: "none", label: "없어요" },
          { value: "has", label: "있어요" },
        ]}
      />
      {status === "has" && (
        <div className="mt-4 space-y-2">
          <p className="text-[13px] text-(--sub)">제외할 원료를 눌러 주세요. 원인을 아직 모르면 ‘아직 몰라요’를 골라 주세요.</p>
          <div className="space-y-2">
            <ChipList id="allergies" itemLabel="제외할 원료" placeholder="예: 오리" suggestions={suggestions} items={allergies} onChange={onAllergiesChange} />
            <ErrorText id="allergies-error">{error}</ErrorText>
          </div>
        </div>
      )}
      <div className="mt-4">
        <Note>{notes[status]}</Note>
      </div>
    </>
  );
}
