"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMockSession } from "@/entities/session/useMockSession";
import { afterLogin, authHref, initialAccountType } from "../returnPath";
import { AccountTypePicker } from "./AccountTypePicker";
import { ActiveSessionPanel } from "./ActiveSessionPanel";
import { PasswordInput } from "./PasswordInput";
import { PawCheckbox } from "@/components/PawCheckbox";

const DEV_TEST_EMAIL = "demo@purrfect.test";
const DEV_TEST_PASSWORD = "demo1234!";
const SHOW_DEV_TEST_AUTOFILL = process.env.NODE_ENV !== "production";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, login, logout } = useMockSession();

  const nextParam = searchParams.get("next");
  const [accountType, setAccountType] = useState(() => initialAccountType(searchParams.get("type"), nextParam));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  if (session) {
    return <ActiveSessionPanel session={session} onLogout={logout} />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await login(email, password, rememberMe);
      if (!result.ok) {
        setErrorMessage(result.error ?? "로그인에 실패했습니다.");
        setNoticeMessage(null);
        return;
      }

      setErrorMessage(null);
      setNoticeMessage(null);
      // 소비자를 고른 채 로그인해도 판매자 계정이면 판매자센터로 간다
      router.push(afterLogin(nextParam, result.accountType === "seller" ? "seller" : accountType));
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleAutofillTestAccount() {
    setEmail(DEV_TEST_EMAIL);
    setPassword(DEV_TEST_PASSWORD);
    setErrorMessage(null);
    setNoticeMessage("테스트 계정 정보를 입력했습니다. 로그인 버튼을 눌러 인증하세요.");
  }

  function showPendingNotice(label: string) {
    setErrorMessage(null);
    setNoticeMessage(`${label} 기능은 서버 연동 후 제공될 예정입니다.`);
  }

  return (
    <section className="w-full px-5 py-14 sm:py-20">
      <div className="mx-auto w-full max-w-[400px]">
        <div className="text-center">
          <h1 className="text-[28px] font-black tracking-[-0.03em] text-[#1f1917]">
            로그인
          </h1>
          <p className="mt-2 text-sm text-[#786b63]">
            실패 없이 고르는 일, 생각보다 간단해요.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-9 space-y-4" noValidate>
          <AccountTypePicker
            value={accountType}
            onChange={setAccountType}
            notes={{ buyer: "로그인하면 보던 화면으로 돌아가요.", seller: afterLogin(nextParam, "seller").startsWith("/community") ? "로그인하면 보던 화면으로 돌아가요." : "로그인하면 판매자센터로 가요." }}
          />

          <div>
            <label htmlFor="login-email" className="mb-1.5 block text-xs font-bold text-[#332a26]">
              이메일
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@example.com"
              className="h-11 w-full rounded-[6px] border border-surface-border bg-[#f8f4f0]/60 px-3.5 text-sm text-[#1f1917] placeholder:text-[#9c8f87] transition focus:border-[#1f1917] focus:bg-white focus:outline-none"
            />
          </div>

          <PasswordInput
            id="login-password"
            label="비밀번호"
            value={password}
            onChange={setPassword}
            placeholder="비밀번호를 입력해 주세요"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <PawCheckbox
              checked={rememberMe}
              onChange={setRememberMe}
              label="로그인 상태 유지"
            />

            <div className="flex items-center gap-2 whitespace-nowrap text-[#786b63]">
              <button type="button" onClick={() => showPendingNotice("이메일 찾기")} className="cursor-pointer hover:text-[#1f1917]">
                이메일 찾기
              </button>
              <span className="text-surface-border" aria-hidden="true">|</span>
              <button type="button" onClick={() => showPendingNotice("비밀번호 찾기")} className="cursor-pointer hover:text-[#1f1917]">
                비밀번호 찾기
              </button>
            </div>
          </div>

          {errorMessage && (
            <p role="alert" className="rounded-[6px] border border-[#e8c6c4] bg-danger-soft px-3 py-2 text-xs font-medium text-danger">
              {errorMessage}
            </p>
          )}

          {noticeMessage && (
            <p role="status" className="rounded-[6px] border border-surface-border bg-[#fafafa] px-3 py-2 text-xs text-foreground-muted">
              {noticeMessage}
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="h-12 w-full cursor-pointer rounded-[6px] bg-brand text-sm font-bold text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? "로그인 중..." : "로그인"}
          </button>

          {SHOW_DEV_TEST_AUTOFILL && (
            <button
              type="button"
              onClick={handleAutofillTestAccount}
              className="h-11 w-full cursor-pointer rounded-[6px] border border-dashed border-brand text-sm font-bold text-brand transition hover:bg-surface-muted"
            >
              테스트 계정 정보 자동 입력
            </button>
          )}
        </form>

        <div className="mt-6 flex items-center justify-between border-t border-[#f1eeec] pt-5 text-xs">
          <span className="text-[#786b63]">아직 회원이 아니신가요?</span>
          <Link
            href={authHref("/signup", nextParam, accountType)}
            className="whitespace-nowrap font-bold text-[#1f1917] underline underline-offset-4 hover:text-brand"
          >
            회원가입
          </Link>
        </div>

        <div className="mt-3 text-center">
          <button
            type="button"
            onClick={() => showPendingNotice("비회원 주문조회")}
            className="cursor-pointer whitespace-nowrap text-xs text-[#8b7e76] hover:text-[#1f1917]"
          >
            비회원 주문조회
          </button>
        </div>
      </div>
    </section>
  );
}
