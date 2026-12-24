"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { SocialAuthProvider } from "@/entities/session/types";
import { useMockSession } from "@/entities/session/useMockSession";
import { resolveSafeReturnPath } from "../returnPath";
import { ActiveSessionPanel } from "./ActiveSessionPanel";
import { PasswordInput } from "./PasswordInput";
import { PawCheckbox } from "./PawCheckbox";
import { SocialLoginButtons } from "./SocialLoginButtons";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, login, loginWithSocial, logout } = useMockSession();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  if (session) {
    return <ActiveSessionPanel session={session} onLogout={logout} />;
  }

  const nextParam = searchParams.get("next");
  const returnPath = resolveSafeReturnPath(nextParam);
  const signupHref = nextParam
    ? `/signup?next=${encodeURIComponent(nextParam)}`
    : "/signup";

  function loginWith(loginEmail: string, loginPassword: string) {
    const result = login(loginEmail, loginPassword, rememberMe);
    if (!result.ok) {
      setErrorMessage(result.error ?? "로그인에 실패했습니다.");
      setNoticeMessage(null);
      return;
    }

    setErrorMessage(null);
    setNoticeMessage(null);
    router.push(returnPath);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    loginWith(email, password);
  }

  function handleSocialLogin(provider: SocialAuthProvider) {
    const result = loginWithSocial(provider, rememberMe);
    if (!result.ok) {
      setErrorMessage(result.error ?? "간편 로그인에 실패했습니다.");
      return;
    }

    setErrorMessage(null);
    setNoticeMessage(null);
    router.push(returnPath);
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
            className="h-12 w-full cursor-pointer rounded-[6px] bg-brand text-sm font-bold text-white transition hover:bg-brand-hover"
          >
            로그인
          </button>

          {/* shortcut: 지금은 어떤 비밀번호든 로그인되는 예시 로그인이다. 인증 API가 생기면 이 버튼을 지운다. */}
          <button
            type="button"
            onClick={() => loginWith("demo@purrfect.test", "demo")}
            className="h-11 w-full cursor-pointer rounded-[6px] border border-dashed border-brand text-sm font-bold text-brand transition hover:bg-surface-muted"
          >
            테스트 계정으로 바로 로그인
          </button>
        </form>

        <div className="my-6 flex items-center gap-3">
          <div className="h-px flex-1 bg-[#f1eeec]" />
          <span className="shrink-0 whitespace-nowrap text-xs font-medium text-[#8b7e76]">간편 로그인</span>
          <div className="h-px flex-1 bg-[#f1eeec]" />
        </div>

        <SocialLoginButtons onSelect={handleSocialLogin} />

        <div className="mt-6 flex items-center justify-between border-t border-[#f1eeec] pt-5 text-xs">
          <span className="text-[#786b63]">아직 회원이 아니신가요?</span>
          <Link
            href={signupHref}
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
