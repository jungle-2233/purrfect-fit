"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <div className="py-24 text-center">
    <p role="alert">상품 정보를 불러오지 못했어요. 검색 조건이나 연결 상태를 확인해 주세요.</p>
    <button type="button" onClick={reset} className="mt-5 rounded-lg bg-brand px-5 py-3 text-white">다시 시도</button>
  </div>;
}
