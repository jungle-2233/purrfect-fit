"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCartDialog } from "@/components/CartDialog";

// href와 opensCart가 없는 메뉴는 아직 화면이 없다. 화면이 생기면 주소를 넣는다.
const groups: { title: string; items: { label: string; href?: string; opensCart?: true }[] }[] = [
  {
    title: "내 아이",
    items: [
      { label: "내 반려동물 홈", href: "/my-page" },
      { label: "아이 프로필", href: "/dog-profile" },
      { label: "내 옷장", href: "/pet-agent" },
    ],
  },
  { title: "쇼핑", items: [{ label: "장바구니", opensCart: true }, { label: "주문 · 배송", href: "/my-page/orders" }, { label: "자주 구매", href: "/my-page/frequent" }, { label: "찜한 상품", href: "/my-page/wishlist" }] },
  { title: "내 활동", items: [{ label: "후기 모음", href: "/my-page/reviews" }, { label: "상품 문의", href: "/my-page/inquiries" }] },
  { title: "도움말", items: [{ label: "고객센터" }, { label: "설정", href: "/my-page/settings" }] },
];

const row = "flex items-center justify-between rounded-[10px] px-3.5 py-2 text-sm";

export function MyPageMenu() {
  const { open } = useCartDialog();
  const pathname = usePathname();
  return (
    <nav aria-label="마이페이지 메뉴" className="grid grid-cols-2 gap-3.5 rounded-2xl border border-(--line) bg-white p-3 lg:grid-cols-1">
      {groups.map(({ title, items }) => (
        <div key={title}>
          <h2 className="px-3.5 py-1 text-xs font-bold text-(--sub)">{title}</h2>
          <ul>
            {items.map(({ label, href, opensCart }) => (
              <li key={label}>
                {href ? (
                  <Link
                    href={href}
                    aria-current={href === pathname ? "page" : undefined}
                    className={`${row} font-bold hover:bg-(--field) aria-[current=page]:bg-(--chip) aria-[current=page]:text-(--brand)`}
                  >
                    {label}
                  </Link>
                ) : opensCart ? (
                  <button type="button" aria-haspopup="dialog" onClick={open} className={`${row} w-full cursor-pointer font-bold hover:bg-(--field)`}>
                    {label}
                  </button>
                ) : (
                  <span className={`${row} text-(--sub)`}>
                    {label} <span className="text-xs">준비 중</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
