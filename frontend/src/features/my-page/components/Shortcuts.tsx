import Link from "next/link";

export function Shortcuts({ dogName }: { dogName?: string }) {
  const items = [
    { label: dogName ? `${dogName}에게 물어보기` : "상품 추천받기", hint: "예산과 상황을 말하면 골라 줘요", href: "/pet-agent" },
    { label: "내 옷장", hint: "산 옷을 입혀 봐요", href: "/pet-agent" },
    { label: "장바구니", hint: "담아 둔 상품을 확인해요", href: "/cart?from=/my-page" },
  ];
  return (
    <ul className="grid gap-4 md:grid-cols-3">
      {items.map(({ label, hint, href }) => (
        <li key={label}>
          <Link href={href} className="block rounded-2xl border border-(--line) bg-white px-5 py-4 hover:border-(--brand)">
            <span className="block text-[15px] font-bold">{label} ›</span>
            <span className="mt-1 block text-[13px] text-(--sub)">{hint}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
