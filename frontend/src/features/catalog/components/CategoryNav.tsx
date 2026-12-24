import Link from "next/link";

const groups = ["", "사료", "간식", "의류·하네스", "산책·외출", "생활용품", "기획전"];

export function CategoryNav({ active = "", query = "" }) {
  return (
    <nav aria-label="쇼핑몰 카테고리" className="border-y border-surface-border bg-white">
      <div className="mx-auto flex max-w-[1440px] gap-7 overflow-x-auto px-6 text-sm font-bold xl:px-[120px]">
        {groups.map(group => (
          <Link key={group} href={{ pathname: "/products", query: { ...(query && {q: query}), ...(group && {category: group}) } }}
            aria-current={active === group ? "page" : undefined}
            className="shrink-0 border-b-2 border-transparent py-3 hover:text-safe aria-[current]:border-safe aria-[current]:text-safe">
            {group || "전체 카테고리"}
          </Link>
        ))}
      </div>
    </nav>
  );
}
