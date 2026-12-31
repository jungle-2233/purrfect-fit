import { useState } from "react";
import { useConfirm } from "@/components/useConfirm";
import { blockPenpal, endPenpal, failureText } from "../api";
import type { PenpalState, PenpalThread } from "../types";

/** 한 번 묻고 펜팔을 마치거나 첫 편지를 거절하거나 상대를 차단한다. 끝나면 새 상태로 onEnded를 부른다. */
export function useEnding({ penpalId, status, isFirstMine, dog }: PenpalThread, onEnded: (next: PenpalState, isRejected: boolean) => void) {
  const { confirm, dialog } = useConfirm();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isRejecting = status === "waiting" && !isFirstMine;

  async function run(work: (penpalId: string) => Promise<PenpalState>, failure: string, isRejected = false) {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      onEnded(await work(penpalId), isRejected);
    } catch (cause) {
      console.error(failure, cause);
      setError(failureText(cause, failure));
    } finally {
      setIsBusy(false);
    }
  }

  async function end() {
    const isOk = isRejecting
      ? await confirm(`${dog.name} 보호자의 편지를 거절할까요?`, "거절하기", { detail: "받은 첫 편지에서 사라져요. 거절했다고 상대에게 알리지 않아요." })
      : await confirm(`${dog.name} 보호자와 펜팔을 마칠까요?`, "마치기", { detail: "더는 편지를 주고받을 수 없어요. 상대에게는 펜팔이 끝났다고만 보여요." });
    if (isOk) await run(endPenpal, isRejecting ? "거절하지 못했어요. 한 번 더 눌러 주세요." : "펜팔을 마치지 못했어요. 한 번 더 눌러 주세요.", isRejecting);
  }

  async function block() {
    const isOk = await confirm(`${dog.name} 보호자를 차단할까요?`, "차단하기", {
      icon: "!",
      isDanger: true,
      detail: status === "ended" ? "다시는 만나지 않고, 주고받은 편지도 목록에서 사라져요." : "펜팔이 바로 끝나고 다시는 만나지 않아요. 상대에게는 펜팔이 끝났다고만 보여요.",
    });
    if (isOk) await run(blockPenpal, "차단하지 못했어요. 한 번 더 눌러 주세요.");
  }

  return { end, block, error, dialog };
}
