import { useState } from "react";

/** 저장하는 동안 두 번 누르지 못하게 하고, 실패하면 서버가 알려 준 이유를 남긴다. */
export function useSave() {
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string>();

  async function save(work: () => Promise<void>) {
    setIsSaving(true);
    setError(undefined);
    try {
      await work();
    } catch (reason) {
      // 서버에 닿지 못하면 브라우저의 영어 문구(TypeError)가 온다
      const isServerMessage = reason instanceof Error && reason.name === "ApiError";
      setError(isServerMessage ? reason.message : "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setIsSaving(false);
    }
  }

  return { isSaving, error, setError, save };
}
