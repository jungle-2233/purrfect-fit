import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";

export const mainButton = "inline-flex min-h-[52px] items-center justify-center rounded-full bg-brand px-6 text-[15px] font-bold text-white transition hover:bg-brand-hover disabled:opacity-60";
export const subButton = "inline-flex min-h-[52px] items-center justify-center rounded-full bg-surface px-6 text-[15px] font-bold text-brand transition hover:bg-white";
/** 휴대폰에서는 버튼을 한 줄에 꽉 채운다. */
export const buttonRow = "flex gap-2.5 [&>:first-child]:max-lg:flex-1";

/** 들판의 버튼을 마우스로 눌렀으면 초점을 거둔다. 그래야 이어서 치는 엔터가 그 버튼이 아니라 채팅을 연다. */
export function letGo({ currentTarget, detail }: MouseEvent<HTMLButtonElement>) {
  if (detail) currentTarget.blur();
}

/** 왼쪽: 강아지가 하는 말 */
export function Intro({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col justify-center gap-3 [grid-area:intro] lg:gap-4">
      <h1 className="text-[28px] font-bold leading-[1.28] tracking-[-0.035em] text-balance wrap-anywhere lg:text-[34px]">{title}</h1>
      {children && <div className="text-[16px] leading-[1.5] text-foreground-muted">{children}</div>}
    </section>
  );
}

/** 오른쪽: 정보와 버튼 */
export function Side({ children }: { children: ReactNode }) {
  return <section className="flex min-w-0 flex-col justify-center gap-5 [grid-area:side]">{children}</section>;
}

export function Facts({ rows }: { rows: [label: string, value: string][] }) {
  return (
    <dl className="flex flex-col gap-2.5 text-[15px]">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4">
          <dt className="shrink-0 text-foreground-muted">{label}</dt>
          <dd className="text-right font-bold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** 모임 고르기 아래의 작은 링크: 저장한 산책 성향 고치기, 지난 산책 */
export function SmallLinks({ hasTemper, hasPast }: { hasTemper: boolean; hasPast: boolean }) {
  const link = "inline-flex min-h-11 items-center text-[14px] font-semibold text-brand underline underline-offset-4";
  return (
    <div className="flex flex-wrap gap-x-5 empty:hidden">
      {hasTemper && <Link href="/walk?view=temper" className={link}>산책 성향 고치기</Link>}
      {hasPast && <Link href="/walk?view=past" className={link}>지난 산책</Link>}
    </div>
  );
}

/** 굵은 한 줄과 설명 */
export function Point({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li>
      <strong className="block text-[16px]">{title}</strong>
      <span className="text-[14px] leading-[1.5] text-foreground-muted wrap-anywhere">{children}</span>
    </li>
  );
}

export function ErrorText({ children }: { children: string | null }) {
  return <p role="alert" className="text-[14px] font-bold leading-[1.5] text-danger empty:hidden">{children}</p>;
}
