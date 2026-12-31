import { useEffect, useState } from "react";
import { openCustomDog } from "@/entities/pet/customDog";

/** 상대 강아지의 3D가 있는 폴더 주소. 받는 중이거나, 없거나, 받지 못했으면 null이다. */
export function useOpponent3d(customModelId: string | null): string | null {
  const [opened, setOpened] = useState<{ id: string; url: string | null } | null>(null);

  useEffect(() => {
    if (customModelId === null) return;
    let isStopped = false;
    void openCustomDog(customModelId).then((url) => {
      if (!isStopped) setOpened({ id: customModelId, url });
    });
    return () => {
      isStopped = true;
    };
  }, [customModelId]);

  return opened?.id === customModelId ? opened.url : null;
}
