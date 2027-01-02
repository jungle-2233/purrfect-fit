"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// href가 없는 메뉴는 아직 화면이 없다. 화면이 생기면 주소를 넣는다.
const groups: { title: string; items: { label: string; href?: string }[] }[] = [
  {
    title: "내 아이",
    items: [
      { label: "마이페이지 홈", href: "/my-page" },
      { label: "아이 프로필", href: "/dog-profile" },
    ],
  },
  { title: "쇼핑", items: [{ label: "주문 · 배송", href: "/my-page/orders" }, { label: "배송지 관리", href: "/my-page/addresses" }, { label: "자주 구매", href: "/my-page/frequent" }, { label: "찜한 상품", href: "/my-page/wishlist" }] },
  { title: "내 활동", items: [
    { label: "예약 내역", href: "/my-page/reservations" },
    { label: "내 업체 후기", href: "/my-page/place-reviews" },
    { label: "찜한 업체", href: "/my-page/place-favorites" },
    { label: "후기 모음", href: "/my-page/reviews" },
    { label: "상품 문의", href: "/my-page/inquiries" },
  ] },
  { title: "도움말", items: [{ label: "고객센터" }, { label: "회원 정보", href: "/my-page/settings" }] },
];

const row = "flex items-center justify-between rounded-[10px] px-3.5 py-2 text-sm";

export function MyPageMenu() {
  const pathname = usePathname();
  return (
    <nav aria-label="마이페이지 메뉴" className="grid grid-cols-2 gap-3.5 rounded-2xl border border-(--line) bg-white p-3 lg:grid-cols-1">
      {groups.map(({ title, items }) => (
        <div key={title}>
          <h2 className="px-3.5 py-1 text-xs font-bold text-(--sub)">{title}</h2>
          <ul>
            {items.map(({ label, href }) => (
              <li key={label}>
                {href ? (
                  <Link
                    href={href}
                    aria-current={href === pathname ? "page" : href === "/my-page/reservations" && pathname.startsWith(href + "/") ? "location" : undefined}
                    className={`${row} font-bold hover:bg-(--field) aria-[current=page]:bg-(--chip) aria-[current=page]:text-(--brand) aria-[current=location]:bg-(--chip) aria-[current=location]:text-(--brand)`}
                  >
                    {label}
                  </Link>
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
