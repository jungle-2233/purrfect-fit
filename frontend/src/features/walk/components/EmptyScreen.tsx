import Link from "next/link";
import { ErrorText, Intro, mainButton, Point, Side, SmallLinks } from "./parts";

/** 열린 모임이 하나도 없을 때 */
export function EmptyScreen({ hasTemper, hasPast, error }: { hasTemper: boolean; hasPast: boolean; error: string | null }) {
  return (
    <>
      <Intro title="아직 모임이 없어요. 제가 첫 모임을 열까요?">서울숲에서 같이 걸을 친구를 기다려 볼게요.</Intro>
      <Side>
        <ol className="flex flex-col gap-4">
          <Point title="날짜와 시간을 골라요">오늘부터 7일 뒤까지 열 수 있어요</Point>
          <Point title="만나고 싶은 친구를 정해요">체중과 마릿수를 고를 수 있어요</Point>
          <Point title="친구가 신청하면 알려드려요">조건이 맞으면 바로 확정돼요</Point>
        </ol>
        <ErrorText>{error}</ErrorText>
        <Link href="/walk?view=new" className={`${mainButton} lg:self-start`}>첫 모임 열기</Link>
        <SmallLinks hasTemper={hasTemper} hasPast={hasPast} />
      </Side>
    </>
  );
}
