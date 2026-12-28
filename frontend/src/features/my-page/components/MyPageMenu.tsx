"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { label: "마이페이지 홈", href: "/my-page" },
  { label: "아이 프로필", href: "/dog-profile" },
  { label: "내 옷장", href: "/pet-agent" },
  { label: "주문 · 배송", href: "/my-page/orders" },
  { label: "찜한 상품", href: "/my-page/wishlist" },
  { label: "후기 모음", href: "/my-page/reviews" },
  { label: "회원 정보", href: "/my-page/settings" },
];

export function MyPageMenu() {
  const pathname = usePathname();
  return (
    <nav aria-label="마이페이지 메뉴" className="rounded-2xl border border-(--line) bg-white p-3">
      <ul className="grid grid-cols-2 gap-x-3.5 lg:grid-cols-1">
        {items.map(({ label, href }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={href === pathname ? "page" : undefined}
              className="block rounded-[10px] px-3.5 py-2 text-sm font-bold hover:bg-(--field) aria-[current=page]:bg-(--chip) aria-[current=page]:text-(--brand)"
            >
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
