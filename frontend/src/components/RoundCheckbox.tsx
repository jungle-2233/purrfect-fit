import type { ComponentProps } from "react";

const MARK = "pointer-events-none absolute hidden size-[16px] text-white";

/** 상품을 고르는 동그란 체크. 누르는 칸이 작지 않게 44px 이상인 label로 감싸 쓴다. */
export function RoundCheckbox(props: Omit<ComponentProps<"input">, "type" | "className">) {
  return (
    <span className="relative grid size-[26px] shrink-0 place-items-center">
      <input {...props} type="checkbox"
        className="peer size-[26px] cursor-pointer appearance-none rounded-full border-2 border-brand/30 bg-white transition checked:border-brand checked:bg-brand indeterminate:border-brand indeterminate:bg-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand" />
      <svg aria-hidden viewBox="0 0 18 18" className={`${MARK} peer-checked:block peer-indeterminate:hidden`} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="m3.5 9.5 3.6 3.6 7.4-8" />
      </svg>
      <svg aria-hidden viewBox="0 0 18 18" className={`${MARK} peer-indeterminate:block`} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
        <path d="M4.5 9h9" />
      </svg>
    </span>
  );
}
