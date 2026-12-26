import Link from "next/link";
import { Card } from "./Card";

/** 로그인해야 볼 수 있는 자리에 넣는다. 로그인하면 next 주소로 돌아온다. */
export function LoginCard({ next, children }: { next: string; children: string }) {
  return (
    <Card title="로그인이 필요해요">
      <p className="mb-3 text-[13px]">{children}</p>
      <Link href={`/login?next=${encodeURIComponent(next)}`} className="self-start rounded-[10px] bg-(--brand) px-4 py-2 text-sm font-bold text-white">
        로그인하기
      </Link>
    </Card>
  );
}
