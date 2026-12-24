import type { ReactNode } from "react";
import { MyPageMenu } from "./MyPageMenu";

/** 마이페이지 화면들이 함께 쓰는 제목과 왼쪽 메뉴 */
export function MyPageFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h1 className="mb-6 text-[26px] leading-8 font-bold">{title}</h1>
      <div className="grid items-start gap-6 lg:grid-cols-[240px_1fr]">
        <MyPageMenu />
        <div className="grid min-w-0 gap-4">{children}</div>
      </div>
    </>
  );
}
