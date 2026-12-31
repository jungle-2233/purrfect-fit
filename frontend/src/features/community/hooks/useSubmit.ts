import { useState } from "react";

/** 저장하는 동안 버튼을 막고, 실패하면 쓴 내용을 둔 채 안내한다. 성공했는지 돌려준다. */
export function useSubmit() {
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(save: () => Promise<void>): Promise<boolean> {
    setIsSaving(true);
    setError(undefined);
    try {
      await save();
      return true;
    } catch (cause) {
      console.error("커뮤니티 글을 저장하지 못했어요.", cause);
      setError("저장하지 못했어요. 잠시 뒤에 다시 시도해 주세요.");
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  return { isSaving, error, submit };
}
