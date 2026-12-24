import Link from "next/link";
import type { Snack } from "../types";

/** 상품 목록과 이어지기 전까지 예시 상품을 바꿔 보는 메뉴. */
export function SnackPicker({ snacks, currentId }: { snacks: Snack[]; currentId: string }) {
  return (
    <nav aria-label="예시 간식" className="mb-4 flex flex-wrap items-center gap-2 text-xs font-bold">
      {snacks.map(({ id, name }) => (
        <Link
          key={id}
          href={`/allergy-check?snack=${id}`}
          aria-current={id === currentId ? "page" : undefined}
          className="rounded-full bg-white px-3.5 py-2 aria-[current]:bg-(--brand) aria-[current]:text-white"
        >
          {name}
        </Link>
      ))}
      <span className="font-normal text-(--sub)">원료는 모두 화면 설명용 예시예요.</span>
    </nav>
  );
}
