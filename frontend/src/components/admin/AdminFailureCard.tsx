import Link from "next/link";
import type { AdminFailure } from "@/lib/adminReports";

const LINK = "inline-flex min-h-11 items-center rounded-xl bg-brand px-5 text-sm font-bold text-white transition hover:bg-brand-hover";

const TEXTS: Record<AdminFailure, { title: string; text: string }> = {
  login: { title: "로그인이 필요해요", text: "관리자 계정으로 로그인해 주세요." },
  forbidden: { title: "관리자만 볼 수 있어요", text: "관리자로 등록된 계정인지 확인해 주세요." },
  missing: { title: "신고를 찾을 수 없어요", text: "지워졌거나 볼 수 없는 신고예요." },
  failed: { title: "신고를 불러오지 못했어요", text: "잠시 후 다시 시도해 주세요." },
};

/** 관리자 화면을 열지 못했을 때의 안내. path는 로그인한 뒤 돌아올 주소, listPath는 신고 목록의 주소 */
export function AdminFailureCard({ failure, path, listPath, onRetry }: { failure: AdminFailure; path: string; listPath: string; onRetry: () => void }) {
  const { title, text } = TEXTS[failure];
  return (
    <section role="alert" className="m-auto grid w-full max-w-md justify-items-center gap-4 rounded-2xl border border-surface-border bg-white p-8 text-center">
      <h1 className="text-lg font-extrabold">{title}</h1>
      <p className="text-sm leading-6 text-foreground-muted">{text}</p>
      {failure === "login" && <Link href={`/login?next=${encodeURIComponent(path)}`} className={LINK}>로그인하기</Link>}
      {failure === "forbidden" && <Link href="/" className={LINK}>쇼핑몰로 가기</Link>}
      {failure === "missing" && <Link href={listPath} className={LINK}>신고 목록으로 가기</Link>}
      {failure === "failed" && <button type="button" onClick={onRetry} className={LINK}>다시 시도</button>}
    </section>
  );
}
