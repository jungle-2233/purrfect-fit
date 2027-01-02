/** 커뮤니티 화면에서 함께 쓰는 모양 */
export const cardStyle = "rounded-[22px] bg-white p-5";
const pill = "inline-flex min-h-[46px] cursor-pointer items-center justify-center rounded-full border px-5 text-[14px] font-bold transition disabled:cursor-default disabled:opacity-50";
export const softButton = `${pill} border-surface-border bg-white/70 text-brand hover:bg-surface aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-white`;
export const mainButton = `${pill} border-brand bg-brand text-white hover:bg-brand-hover`;
export const fieldStyle = "w-full rounded-xl border border-surface-border bg-surface px-3.5 py-3 text-[15px] placeholder:text-foreground-muted";
/** 상담 중 입력칸과 그 아래(대화와 안내)의 폭. 양 끝이 맞아야 가운데로 보인다. */
export const TALK_WIDTH = "max-w-[920px]";
/** 상담에서 왼쪽에 붙는 답. 오른쪽의 내가 쓴 말과 엇갈려 보인다. */
export const replySide = "sm:max-w-[88%]";
/** 사진 위에 얹는 칸의 바탕 */
export const onPhoto = "bg-[#fffbf8]/95 text-foreground";
export const tagStyle = "w-fit rounded-xl bg-surface-muted px-2.5 py-[3px] text-[12px] font-bold whitespace-nowrap text-brand";
/** 커뮤니티 홈 왼쪽의 큰 제목. 상태가 바뀌면 초점을 받는다. */
export const homeTitle = "text-[28px] leading-[1.3] font-bold tracking-[-0.035em] break-keep outline-none lg:text-[34px]";
export const pageTitle = "min-w-0 text-[24px] leading-[1.35] font-bold tracking-[-0.03em] break-keep sm:text-[28px]";
