"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { PawIcon } from "@/components/icons";
import type { SocialAuthProvider } from "@/entities/session/types";
import { useMockSession } from "@/entities/session/useMockSession";
import { ActiveSessionPanel } from "./ActiveSessionPanel";
import { SocialLoginButtons } from "./SocialLoginButtons";

export function LoginForm() {
  const router = useRouter();
  const { session, login, loginWithSocial, logout } = useMockSession();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  if (session) {
    return <ActiveSessionPanel session={session} onLogout={logout} />;
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const result = login(email, password, rememberMe);
    if (!result.ok) {
      setErrorMessage(result.error ?? "로그인에 실패했습니다.");
      setNoticeMessage(null);
      return;
    }

    setErrorMessage(null);
    setNoticeMessage(null);
    router.push("/");
  }

  function handleSocialLogin(provider: SocialAuthProvider) {
    const result = loginWithSocial(provider, rememberMe);
    if (!result.ok) {
      setErrorMessage(result.error ?? "간편 로그인에 실패했습니다.");
      return;
    }

    setErrorMessage(null);
    setNoticeMessage(null);
    router.push("/");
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

          <div>
            <label htmlFor="login-password" className="mb-1.5 block text-xs font-bold text-[#332a26]">
              비밀번호
            </label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="비밀번호를 입력해 주세요"
                className="h-11 w-full rounded-[6px] border border-surface-border bg-[#f8f4f0]/60 px-3.5 pr-11 text-sm text-[#1f1917] placeholder:text-[#9c8f87] transition focus:border-[#1f1917] focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                aria-label={showPassword ? "비밀번호 숨기기" : "비밀번호 표시"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 flex w-10 cursor-pointer items-center justify-center text-[#786b63] transition hover:text-[#1f1917]"
              >
                <PasswordVisibilityIcon visible={showPassword} />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <RememberMeCheckbox checked={rememberMe} onChange={setRememberMe} />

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
        </form>

        <div className="my-6 flex items-center gap-3">
          <div className="h-px flex-1 bg-[#f1eeec]" />
          <span className="shrink-0 whitespace-nowrap text-xs font-medium text-[#8b7e76]">간편 로그인</span>
          <div className="h-px flex-1 bg-[#f1eeec]" />
        </div>

        <SocialLoginButtons onSelect={handleSocialLogin} />

        <LoginFooterLinks onPendingAction={showPendingNotice} />
      </div>
    </section>
  );
}

function PasswordVisibilityIcon({ visible }: { visible: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {visible ? (
        <>
          <path d="M2.5 12s3.8-6.5 9.5-6.5S21.5 12 21.5 12s-3.8 6.5-9.5 6.5S2.5 12 2.5 12Z" />
          <circle cx="12" cy="12" r="2.8" />
        </>
      ) : (
        <>
          <path d="M10.7 5.7A9.7 9.7 0 0 1 12 5.5c5.7 0 9.5 6.5 9.5 6.5a17.2 17.2 0 0 1-2.8 3.6" />
          <path d="M6.3 6.8A16.8 16.8 0 0 0 2.5 12s3.8 6.5 9.5 6.5a9.4 9.4 0 0 0 4.3-1" />
          <path d="M14.1 14.1a2.8 2.8 0 0 1-4.2-3.9" />
          <path d="M3.5 3.5l17 17" />
        </>
      )}
    </svg>
  );
}

function RememberMeCheckbox({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="group flex cursor-pointer select-none items-center gap-2 whitespace-nowrap text-[#5c4e46]">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={`flex size-[18px] shrink-0 items-center justify-center rounded-[4px] border transition peer-focus-visible:ring-2 peer-focus-visible:ring-brand/30 peer-focus-visible:ring-offset-1 ${
          checked
            ? "border-brand bg-brand text-white"
            : "border-[#d6cbc3] bg-white text-[#e2dad4] group-hover:border-brand/60 group-hover:text-brand/40"
        }`}
      >
        <PawIcon className="w-[12px]" />
      </span>
      <span>로그인 상태 유지</span>
    </label>
  );
}

function LoginFooterLinks({
  onPendingAction,
}: {
  onPendingAction: (label: string) => void;
}) {
  return (
    <>
      <div className="mt-6 flex items-center justify-between border-t border-[#f1eeec] pt-5 text-xs">
        <span className="text-[#786b63]">아직 회원이 아니신가요?</span>
        <button
          type="button"
          onClick={() => onPendingAction("회원가입")}
          className="cursor-pointer whitespace-nowrap font-bold text-[#1f1917] underline underline-offset-4 hover:text-brand"
        >
          회원가입
        </button>
      </div>

      <div className="mt-3 text-center">
        <button
          type="button"
          onClick={() => onPendingAction("비회원 주문조회")}
          className="cursor-pointer whitespace-nowrap text-xs text-[#8b7e76] hover:text-[#1f1917]"
        >
          비회원 주문조회
        </button>
      </div>
    </>
  );
}
