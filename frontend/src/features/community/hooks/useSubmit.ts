import { useState } from "react";
import { ApiError } from "@/lib/apiClient";

/** 저장하는 동안 버튼을 막고, 실패하면 쓴 내용을 둔 채 failed로 안내한다. 횟수를 다 썼으면(429) 서버의 안내를 그대로 보여 준다. 성공했는지 돌려준다. */
export function useSubmit() {
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(save: () => Promise<void>, failed = "저장하지 못했어요. 잠시 뒤에 다시 시도해 주세요."): Promise<boolean> {
    setIsSaving(true);
    setError(undefined);
    try {
      await save();
      return true;
    } catch (cause) {
      console.error("커뮤니티 글을 저장하지 못했어요.", cause);
      setError(cause instanceof ApiError && cause.status === 429 ? cause.message : failed);
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  return { isSaving, error, submit };
}
