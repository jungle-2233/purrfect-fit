import type { ReactNode } from "react";
import { pageTitle } from "./styles";

/** 상담 화면의 제목과 안내. 상담은 진단이나 처방이 아니라는 말을 늘 보여 준다. */
export function ConsultFrame({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[772px] flex-col gap-4 pt-4">
      <div>
        <h1 className={pageTitle}>AI 건강 상담</h1>
        <p className="mt-1 text-[15px] text-foreground-muted">진단이나 처방이 아닌 상담이에요.</p>
      </div>
      {children}
    </div>
  );
}

/** 임시: API가 없어도 다음 화면을 볼 수 있게 하는 버튼 자리. 상담 API를 연결하면 지운다. */
export function PreviewTools({ children }: { children: ReactNode }) {
  return (
    <section aria-label="미리 보기용 버튼" className="rounded-[22px] border border-dashed border-brand/40 p-4">
      <p className="text-[13px] font-semibold text-foreground-muted">미리 보기용 버튼이에요. 실제 화면에는 나오지 않아요.</p>
      <div className="mt-2.5 flex flex-wrap gap-2">{children}</div>
    </section>
  );
}
