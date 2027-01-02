import Link from "next/link";
import { dayText, timeText } from "../text";
import type { PastWalk } from "../types";
import { Friends, type FriendActions } from "./Friends";
import { ErrorText, Intro, mainButton, Side } from "./parts";

const STATUS: Record<PastWalk["status"], { note: string; title: string }> = {
  open: { note: "", title: "" }, // 아직 끝나지 않은 모임은 들판에서 본다
  ended: { note: "끝난 모임", title: "이 산책은 끝났어요." },
  cancelled: { note: "취소된 모임", title: "이 산책 모임은 취소됐어요." },
  left: { note: "참가를 취소한 모임", title: "참가를 취소한 모임이에요." },
};

const back = <Link href="/walk" className={`${mainButton} lg:self-start`}>모임 목록</Link>;

/** 끝나거나 취소된 지 30일이 안 된 모임과 내가 참가를 취소한 모임. 시작이 늦은 것부터 */
export function PastList({ walks }: { walks: PastWalk[] }) {
  return (
    <>
      <Intro title={walks.length === 0 ? "지난 산책이 없어요." : "지난 산책이에요."}>30일 동안 보이고, 함께한 친구를 차단하거나 신고할 수 있어요.</Intro>
      <Side>
        <ul className="flex flex-col gap-2">
          {walks.map((walk) => (
            <li key={walk.walkId}>
              <Link href={`/walk?view=field&walkId=${walk.walkId}`} className="block rounded-[22px] bg-surface px-4 py-3 transition hover:bg-white">
                <strong className="block text-[14px]">{dayText(walk.startsAt)} {timeText(walk.startsAt)}</strong>
                <span className="text-[13px] text-foreground-muted">{STATUS[walk.status].note}</span>
              </Link>
            </li>
          ))}
        </ul>
        {back}
      </Side>
    </>
  );
}

/** 지난 산책이나 종 알림에서 지난 모임을 열었을 때 */
export function PastScreen({ walk, isBusy, error, ...actions }: FriendActions & { walk: PastWalk; isBusy: boolean; error: string | null }) {
  return (
    <>
      <Intro title={STATUS[walk.status].title}>{dayText(walk.startsAt)} {timeText(walk.startsAt)} 모임이에요.</Intro>
      <Side>
        <Friends walk={walk} isBusy={isBusy} {...actions} />
        <ErrorText>{error}</ErrorText>
        {back}
      </Side>
    </>
  );
}
