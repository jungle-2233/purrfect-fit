import { Card, Note } from "@/components/Card";
import type { PricePhotoRead, ServiceDraft } from "../../placeTypes";
import { plainButton, textButton } from "./fields";

type Props = {
  read: PricePhotoRead;
  /** 하나를 고치는 동안에는 확인할 내용만 보여 준다. */
  isEditing: boolean;
  onOpen: (draft: ServiceDraft) => void;
  onDrop: (draft: ServiceDraft) => void;
};

/** 요금표 사진에서 읽은 초안. 하나씩 열어 확인하고 저장해야 가게에 들어간다. */
export function PhotoDrafts({ read, isEditing, onOpen, onDrop }: Props) {
  if (read.services.length === 0) return null;
  return (
    <Card title={isEditing ? "사진에서 확인할 내용" : `사진에서 ${read.services.length}개를 읽었어요`}>
      <div className="grid gap-3">
        {!isEditing && <p className="text-sm text-(--sub)">아직 저장하지 않았어요. 하나씩 열어 사진과 같은지 확인하고 저장해 주세요. 새로고침하면 사라져요.</p>}
        {!isEditing && (
          <ul className="grid gap-2">
            {read.services.map((draft, index) => (
              <li key={index} className="flex items-center justify-between gap-2 rounded-[10px] border border-(--line) px-3 py-2">
                <span className="min-w-0 text-sm font-bold">{draft.name}</span>
                <span className="flex shrink-0 items-center gap-1">
                  <button type="button" aria-label={`${draft.name} 빼기`} className={textButton} onClick={() => onDrop(draft)}>빼기</button>
                  <button type="button" aria-label={`${draft.name} 확인하기`} className={plainButton} onClick={() => onOpen(draft)}>확인하기</button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {read.notes.length > 0 && <Note>{read.notes.map((note) => `· ${note}`).join("\n")}</Note>}
      </div>
    </Card>
  );
}
