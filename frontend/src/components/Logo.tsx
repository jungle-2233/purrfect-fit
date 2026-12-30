import { Noto_Sans_KR } from "next/font/google";
import Link from "next/link";
import { PawIcon } from "./icons";

const notoSansKr = Noto_Sans_KR({ subsets: ["latin"] });

/** isCompact: 휴대폰에서 글자를 숨기고 발바닥만 남긴다. 버튼이 많은 헤더가 화면 밖으로 넘치지 않게 한다. */
export function Logo({ isCompact = false }) {
  return (
    <Link
      href="/pet-agent"
      className={`${notoSansKr.className} flex shrink-0 items-center gap-[11px] text-base font-black whitespace-nowrap text-brand lg:text-[25px]`}
    >
      <span className="flex size-[34px] items-center justify-center rounded-[10px] bg-brand">
        <PawIcon className="w-[23px] text-white" />
      </span>
      <span className={isCompact ? "max-[480px]:sr-only" : undefined}>이렇개딱맞냥</span>
    </Link>
  );
}
