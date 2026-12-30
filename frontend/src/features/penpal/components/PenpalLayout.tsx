import type { ReactNode } from "react";

interface PenpalLayoutProps {
  title: string;
  /** 제목 아래의 설명과 고르는 버튼 */
  intro?: ReactNode;
  stage?: ReactNode;
  side?: ReactNode;
  action?: ReactNode;
  /** 넓은 화면에서 action을 아래 전체 대신 왼쪽 글 밑에 놓을지 */
  isActionLeft?: boolean;
}

const BOTTOM = "lg:[grid-template-areas:'intro_stage_side'_'action_action_action'] lg:grid-rows-[minmax(0,1fr)_auto]";
const LEFT = "lg:[grid-template-areas:'intro_stage_side'_'action_stage_side'] lg:grid-rows-[1fr_1fr]";

/** 개개팅 화면의 틀. 콩이 화면처럼 가운데에 무대를 두고, 휴대폰에서는 위에서 아래로 늘어놓는다. */
export function PenpalLayout({ title, intro, stage, side, action, isActionLeft = false }: PenpalLayoutProps) {
  return (
    // 헤더 뒤까지 배경색을 채운다. 위쪽 여백은 글자 메뉴 헤더의 높이와 같다
    <div className="-mt-[76px] flex flex-1 flex-col bg-personalized pt-[76px]">
      <p className="mx-4 mt-1 self-center rounded-full bg-warn-soft px-4 py-1.5 text-center text-[13px] font-semibold text-warn">
        미리 보기예요. 상대는 예시이고 편지는 전달되지 않아요.
      </p>
      <div
        className={`mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-4 px-4 pt-4 pb-6 [grid-template-areas:'intro'_'stage'_'side'_'action'] max-lg:content-start sm:px-6 lg:min-h-[600px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.9fr)_minmax(0,1fr)] xl:px-[120px] ${isActionLeft ? LEFT : BOTTOM}`}
      >
        <section className={`flex min-w-0 flex-col gap-3 [grid-area:intro] lg:gap-4 ${isActionLeft ? "lg:justify-end" : "lg:justify-center"}`}>
          <h1 className="text-[28px] font-bold leading-[1.28] tracking-[-0.035em] text-balance wrap-anywhere lg:text-[34px]">{title}</h1>
          {intro}
        </section>
        {stage && <div className="flex min-w-0 flex-col items-center justify-center gap-2.5 [grid-area:stage]">{stage}</div>}
        {side && <div className="flex min-w-0 flex-col justify-center gap-3 [grid-area:side] lg:gap-4">{side}</div>}
        {action && <div className="min-w-0 [grid-area:action]">{action}</div>}
      </div>
    </div>
  );
}
