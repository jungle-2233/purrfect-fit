"use client";

import { Intro, mainButton } from "@/features/walk/components/parts";

export default function WalkError() {
  return (
    <main role="alert" className="flex flex-1 flex-col items-center justify-center gap-6 bg-personalized px-4 py-24 text-center">
      <Intro title="산책 모임에 잠깐 문제가 생겼어요.">신청한 모임은 그대로 있어요. 다시 들어와 주세요.</Intro>
      {/* 배포로 화면 파일이 바뀌었을 수도 있어서 새로 받는다 */}
      <button type="button" onClick={() => window.location.reload()} className={mainButton}>다시 들어가기</button>
    </main>
  );
}
