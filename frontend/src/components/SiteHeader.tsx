import Link from "next/link";
import { PawIcon, SearchIcon } from "./icons";
import { CartLink } from "./CartLink";
import { MyMenu } from "./MyMenu";
import { NotificationMenu } from "./NotificationMenu";
import { PetMenu } from "./PetMenu";

// 검색은 화면이 생기면 연결한다.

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
        <nav aria-label="내 메뉴" className="ml-auto flex items-center gap-3 text-[13px] font-bold lg:gap-5">
          <PetMenu />
          <NotificationMenu />
          <MyMenu />
          <CartLink />
        </nav>
      </div>
    </header>
  );
}
