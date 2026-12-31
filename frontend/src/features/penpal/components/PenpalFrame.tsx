import type { ReactNode } from "react";

/** 개개팅 화면의 배경 */
export function PenpalFrame({ children }: { children: ReactNode }) {
  return (
    // 헤더 뒤까지 배경색을 채운다. 위쪽 여백은 글자 메뉴 헤더의 높이와 같다
    <div className="-mt-[76px] flex flex-1 flex-col bg-personalized pt-[76px]">
      {children}
    </div>
  );
}
