import Link from "next/link";
import { useCartDialog } from "@/components/CartDialog";

const card = "block w-full rounded-2xl border border-(--line) bg-white px-5 py-4 text-left hover:border-(--brand)";

function CardText({ label, hint }: { label: string; hint: string }) {
  return (
    <>
      <span className="block text-[15px] font-bold wrap-anywhere">{label} ›</span>
      <span className="mt-1 block text-[13px] text-(--sub)">{hint}</span>
    </>
  );
}

export function Shortcuts({ dogName }: { dogName?: string }) {
  const { open } = useCartDialog();

  return (
    <ul className="grid gap-4 md:grid-cols-3">
      <li>
        <Link href="/pet-agent" className={card}>
          <CardText label={dogName ? `${dogName}에게 물어보기` : "상품 추천받기"} hint="예산과 상황을 말하면 골라 줘요" />
        </Link>
      </li>
      <li>
        <Link href="/pet-agent" className={card}>
          <CardText label="내 옷장" hint="산 옷을 입혀 봐요" />
        </Link>
      </li>
      <li>
        <button type="button" aria-haspopup="dialog" onClick={open} className={`${card} cursor-pointer`}>
          <CardText label="장바구니" hint="담아 둔 상품을 확인해요" />
        </button>
      </li>
    </ul>
  );
}
