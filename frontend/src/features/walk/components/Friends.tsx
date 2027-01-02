import { useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { PawIcon } from "@/components/icons";
import { ReportDialog } from "@/components/ReportDialog";
import { useConfirm } from "@/components/useConfirm";
import { failureText, type reportMember } from "../api";
import { REPORT_REASONS } from "../text";
import type { ConfirmedWalk, WalkFriend } from "../types";

export type FriendActions = {
  onBlock: (memberId: string, onDone: () => void) => void;
  /** 신고하면 차단도 함께 된다. 못 보내면 오류를 낸다. */
  onReport: (memberId: string, draft: Parameters<typeof reportMember>[2]) => Promise<void>;
};

type Props = FriendActions & {
  walk: ConfirmedWalk;
  isBusy: boolean;
  /** 참가자는 참가를, 모임장은 모임을 취소한다. 끝난 모임이면 없다. */
  onCancel?: () => void;
};

const button = "min-h-11 min-w-11 px-1.5 text-[14px] font-semibold underline underline-offset-4 disabled:text-foreground-muted disabled:no-underline";

/** 함께 걷는 친구를 차단하고 신고하는 목록. 같이 있다가 참가를 취소한 친구도 보여 준다. */
export function Friends({ walk, isBusy, onBlock, onReport, onCancel }: Props) {
  const { confirm, dialog } = useConfirm();
  const [reporting, setReporting] = useState<WalkFriend | null>(null);
  const { members, leftMembers } = walk.confirmed;
  if (members.length + leftMembers.length === 0) return null;

  async function block(friend: WalkFriend) {
    const isOk = await confirm(`${friend.name} 보호자를 차단할까요?`, "차단하기", {
      icon: "!",
      isDanger: true,
      detail: "다음부터 같은 모임에서 만나지 않고, 펜팔 중이면 펜팔도 끝나요. 차단했다고 상대에게 알리지 않아요.",
    });
    if (isOk) onBlock(friend.memberId, () => void askToCancel(friend));
  }

  /** 이미 확정된 모임에는 둘 다 남는다. 아직 취소할 수 있으면 차단한 사람에게만 묻는다. */
  async function askToCancel(friend: WalkFriend) {
    const isHere = members.some(({ memberId }) => memberId === friend.memberId);
    if (!onCancel || !isHere || friend.isBlocked || new Date(walk.startsAt) <= new Date()) return;
    const isHost = walk.role === "host";
    const isOk = await confirm(isHost ? "모임도 취소할까요?" : "참가도 취소할까요?", isHost ? "모임 취소하기" : "참가 취소하기", {
      cancelLabel: "그대로 두기",
      isDanger: true,
      detail: `${friend.name} 보호자는 이 모임에 그대로 있어요. ${isHost ? "취소하면 모임 전체가 없어지고 참가자 모두에게 알려요." : "취소하면 모임장에게 알리지만 까닭은 적지 않아요."}`,
    });
    if (isOk) onCancel();
  }

  const row = (friend: WalkFriend, note: string | null) => (
    <li key={friend.memberId} className="flex items-center gap-2.5">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-soft text-brand">
        {friend.imageUrl ? <AssetImage src={friend.imageUrl} alt="" className="size-full object-cover" /> : <PawIcon className="w-4" />}
      </span>
      <span className="min-w-0 flex-1 leading-[1.3]">
        <strong className="block truncate">{friend.name}</strong>
        {note && <span className="text-[12px] text-foreground-muted">{note}</span>}
      </span>
      <button type="button" disabled={isBusy || friend.isBlocked} onClick={() => void block(friend)} aria-label={`${friend.name} 보호자 ${friend.isBlocked ? "차단함" : "차단하기"}`} className={`${button} text-foreground-muted`}>{friend.isBlocked ? "차단함" : "차단"}</button>
      <button type="button" disabled={isBusy || friend.isReported} onClick={() => setReporting(friend)} aria-label={`${friend.name} 보호자 ${friend.isReported ? "신고함" : "신고하기"}`} className={`${button} text-danger`}>{friend.isReported ? "신고함" : "신고"}</button>
    </li>
  );

  return (
    <section>
      <h2 className="text-[16px] font-bold">{walk.status === "open" ? "함께 걷는 친구" : "함께한 친구"}</h2>
      <ul className="mt-1 flex flex-col">
        {members.map((member) => row(member, member.isHost ? "모임장" : null))}
        {leftMembers.map((friend) => row(friend, "참가 취소"))}
      </ul>
      {dialog}
      {reporting && (
        <ReportDialog dogName={reporting.name} reasons={REPORT_REASONS} canAlwaysWrite
          detail="운영팀이 모임 내용과 공지를 확인해요. 채팅은 남지 않으니 있었던 일을 적어 주세요. 신고하면 차단도 함께 돼요."
          sentDetail={`${reporting.name} 보호자를 차단했어요. 다음부터 같은 모임에서 만나지 않아요.`} sentLabel="닫기"
          send={(draft) => onReport(reporting.memberId, draft)} failureText={failureText}
          onClose={() => setReporting(null)}
          onReported={() => {
            setReporting(null);
            void askToCancel(reporting);
          }} />
      )}
    </section>
  );
}
