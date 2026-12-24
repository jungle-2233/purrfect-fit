import { Card } from "@/components/Card";
import type { MyInquiry, MyReview } from "../types";

type RowProps = { title: string; info: string; badge: string; isStrong?: boolean };

function Row({ title, info, badge, isStrong }: RowProps) {
  return (
    <li className="flex items-center justify-between gap-3 rounded-[10px] bg-(--field) px-3.5 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-bold">{title}</p>
        <p className="text-xs text-(--sub)">{info}</p>
      </div>
      <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${isStrong ? "bg-(--brand) text-white" : "bg-(--chip) text-(--brand)"}`}>
        {badge}
      </span>
    </li>
  );
}

function Empty({ title, hint }: { title: string; hint: string }) {
  return (
    <>
      <p className="text-sm font-bold">{title}</p>
      <p className="mt-1 text-[13px] text-(--sub)">{hint}</p>
    </>
  );
}

export function ActivityCards({ reviews, inquiries }: { reviews: MyReview[]; inquiries: MyInquiry[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card title={reviews.length ? "후기 모음 (예시)" : "후기 모음"}>
        {reviews.length ? (
          <ul className="grid gap-3">
            {reviews.map(({ id, productName, info, reaction }) => (
              <Row key={id} title={productName} info={info} badge={reaction} />
            ))}
          </ul>
        ) : (
          <Empty title="아직 쓴 후기가 없어요" hint="상품을 받은 뒤에 남길 수 있어요" />
        )}
      </Card>
      <Card title={inquiries.length ? "상품 문의 (예시)" : "상품 문의"}>
        {inquiries.length ? (
          <ul className="grid gap-3">
            {inquiries.map(({ id, question, productName, isAnswered }) => (
              <Row key={id} title={question} info={productName} badge={isAnswered ? "답변 완료" : "답변 기다리는 중"} isStrong={isAnswered} />
            ))}
          </ul>
        ) : (
          <Empty title="아직 남긴 문의가 없어요" hint="상품 상세에서 물어볼 수 있어요" />
        )}
      </Card>
    </div>
  );
}
