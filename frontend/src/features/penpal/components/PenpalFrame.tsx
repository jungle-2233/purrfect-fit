import type { ReactNode } from "react";

/** 개개팅 화면의 배경과 미리 보기 안내 */
export function PenpalFrame({ children }: { children: ReactNode }) {
  return (
    // 헤더 뒤까지 배경색을 채운다. 위쪽 여백은 글자 메뉴 헤더의 높이와 같다
    <div className="-mt-[76px] flex flex-1 flex-col bg-personalized pt-[76px]">
      <p className="mx-4 mt-1 self-center rounded-full bg-warn-soft px-4 py-1.5 text-center text-[13px] font-semibold text-warn">
        미리 보기예요. 상대는 예시이고 편지는 전달되지 않아요.
      </p>
      {children}
    </div>
  );
}
