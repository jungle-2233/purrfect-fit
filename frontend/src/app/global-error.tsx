"use client";

import Link from "next/link";
import "./globals.css";

/** 어느 화면에서든 오류를 잡지 못했을 때. 이것이 없으면 Next.js의 까만 영어 화면이 나온다. layout.tsx를 대신하므로 html부터 그린다. */
export default function GlobalError() {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="flex min-h-full flex-col items-center justify-center gap-6 px-4 text-center">
        <title>이렇개딱맞냥</title>
        <main role="alert" className="flex flex-col gap-3">
          <h1 className="text-[28px] font-bold leading-[1.28] tracking-[-0.035em]">화면을 보여 드리지 못했어요.</h1>
          <p className="text-[16px] leading-[1.5] text-foreground-muted">잠깐 생긴 문제일 수 있어요. 다시 열어 주세요.</p>
        </main>
        <div className="flex gap-2.5">
          <button type="button" onClick={() => window.location.reload()} className="min-h-[52px] rounded-full bg-brand px-6 text-[15px] font-bold text-white hover:bg-brand-hover">다시 열기</button>
          <Link href="/" className="inline-flex min-h-[52px] items-center rounded-full bg-surface px-6 text-[15px] font-bold text-brand hover:bg-white">처음 화면으로</Link>
        </div>
      </body>
    </html>
  );
}
