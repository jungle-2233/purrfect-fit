import { SearchIcon } from "./icons";
import { Logo } from "./Logo";
import { CartLink } from "./CartLink";
import { MyMenu } from "./MyMenu";
import { NotificationMenu } from "./NotificationMenu";
import { PetMenu } from "./PetMenu";

// 검색은 화면이 생기면 연결한다.

export function SiteHeader() {
  return (
    <header className="border-b border-(--line) bg-white">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-2 gap-y-3 lg:gap-x-8 px-5 py-[15px]">
        <Logo />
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
