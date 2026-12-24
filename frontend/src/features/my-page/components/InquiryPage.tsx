import { toDotDate } from "@/lib/date";
import type { MyInquiry } from "../types";
import { MyPageFrame } from "./MyPageFrame";
import { ProductLine } from "./ProductLine";

const columns = "md:grid-cols-[minmax(0,5fr)_minmax(0,5fr)_90px_120px] md:gap-5";

export function InquiryPage({ inquiries }: { inquiries: MyInquiry[] }) {
  return (
    <MyPageFrame title="상품 문의">
      <section aria-label="상품 문의 내역" className="rounded-2xl border border-(--line) bg-white px-5 py-5 sm:px-7">
        <h2 className="border-b-2 border-(--brand) pb-3 text-lg font-bold">
          문의 내역 {inquiries.length > 0 && <span className="text-sm font-normal text-(--sub)">예시</span>}
        </h2>
        <div aria-hidden className={`hidden border-b border-(--line) py-3 text-center text-[13px] font-bold text-(--sub) md:grid ${columns}`}>
          <span>상품 정보</span>
          <span>문의 내용</span>
          <span>작성일</span>
          <span>답변</span>
        </div>
        {inquiries.length ? (
          <ul className="divide-y divide-(--line)">
            {inquiries.map(({ id, productId, question, askedOn, answer }) => (
              <li key={id} className={`grid items-center gap-3 py-5 ${columns}`}>
                <ProductLine productId={productId} />
                {answer ? (
                  <details>
                    <summary className="cursor-pointer text-sm font-bold">{question}</summary>
                    <p className="mt-3 rounded-[10px] bg-(--field) p-3.5 text-sm leading-6"><b>답변</b> {answer}</p>
                  </details>
                ) : (
                  <p className="text-sm font-bold">{question}</p>
                )}
                <p className="text-sm text-(--sub) md:text-center">{toDotDate(askedOn)}</p>
                <p className={`justify-self-start rounded-full px-3 py-1 text-xs font-bold md:justify-self-center ${answer ? "bg-(--brand) text-white" : "bg-(--chip) text-(--brand)"}`}>
                  {answer ? "답변 완료" : "기다리는 중"}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="border-b border-(--line) py-12 text-center text-sm">아직 남긴 문의가 없어요.</p>
        )}
      </section>
    </MyPageFrame>
  );
}
