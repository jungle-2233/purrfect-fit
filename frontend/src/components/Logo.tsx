import { Noto_Sans_KR } from "next/font/google";
import Link from "next/link";
import { PawIcon } from "./icons";

const notoSansKr = Noto_Sans_KR({ subsets: ["latin"] });

export function Logo() {
  return (
    <Link
      href="/pet-agent"
      className={`${notoSansKr.className} flex shrink-0 items-center gap-[11px] text-base font-black whitespace-nowrap text-brand lg:text-[25px]`}
    >
      <span className="flex size-[34px] items-center justify-center rounded-[10px] bg-brand">
        <PawIcon className="w-[23px] text-white" />
      </span>
      이렇개딱맞냥
    </Link>
  );
}
