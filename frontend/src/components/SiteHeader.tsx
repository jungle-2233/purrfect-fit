import Link from "next/link";
import { BagIcon, PawIcon, SearchIcon, UserIcon } from "./icons";

// 검색, 장바구니, 마이는 화면이 생기면 연결한다.
const pending = "flex items-center gap-1.5 disabled:cursor-default";

export function SiteHeader() {
  return (
    <header className="border-b border-(--line) bg-white">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-8 gap-y-3 px-5 py-[15px]">
        <Link href="/" className="flex items-center gap-[11px] text-[25px] leading-[34px] font-black text-(--brand)">
          <span className="flex size-[34px] items-center justify-center rounded-[10px] bg-(--brand)">
            <PawIcon className="w-[23px] text-white" />
          </span>
          이렇개 딱맞냥
        </Link>
        <div className="order-last flex h-[46px] w-full items-center gap-2.5 rounded-xl border border-(--line) bg-(--field) px-3.5 text-(--brand) lg:order-none lg:w-auto lg:flex-1">
          <SearchIcon className="size-[22px] shrink-0" />
          <input type="search" disabled aria-label="상품 검색 (준비 중)" placeholder="상품 검색" className="w-full bg-transparent text-[15px] placeholder:text-(--sub)" />
        </div>
        <nav aria-label="내 메뉴" className="ml-auto flex items-center gap-6 text-sm font-bold">
          <Link href="/dog-profile" className="flex items-center gap-1.5">
            <span className="flex size-[30px] items-center justify-center rounded-full bg-(--chip)">
              <PawIcon className="w-[18px] text-(--brand)" />
            </span>
            <span className="max-sm:sr-only">내 반려동물</span>
          </Link>
          <button type="button" disabled title="준비 중" className={pending}>
            <BagIcon className="size-[22px] text-(--brand)" />
            <span className="max-sm:sr-only">장바구니</span>
          </button>
          <button type="button" disabled title="준비 중" className={pending}>
            <UserIcon className="size-5 text-(--brand)" />
            <span className="max-sm:sr-only">마이</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
