import { useConfirm } from "@/components/useConfirm";

/** 한 번 묻고 개개팅 참여를 끄는 작은 버튼 */
export function LeaveButton({ isBusy, onLeave }: { isBusy: boolean; onLeave: () => void }) {
  const { confirm, dialog } = useConfirm();

  async function leave() {
    if (await confirm("개개팅 참여를 끌까요?", "참여 끄기", { detail: "새 친구는 더 만나지 않고, 하던 펜팔은 그대로 이어져요." })) onLeave();
  }

  return (
    <>
      <button type="button" disabled={isBusy} onClick={() => void leave()} className="min-h-11 text-[13px] text-foreground-muted underline underline-offset-2 hover:text-foreground disabled:opacity-60">
        개개팅 참여 끄기
      </button>
      {dialog}
    </>
  );
}
