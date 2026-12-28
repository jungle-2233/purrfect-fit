"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMockSession } from "@/entities/session/useMockSession";
import { ActiveSessionPanel } from "./ActiveSessionPanel";
import { PasswordInput } from "./PasswordInput";
import { resolveSafeReturnPath } from "../returnPath";
import { SignupTerms } from "./SignupTerms";

export function SignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, signup, logout } = useMockSession();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [agreedPrivacy, setAgreedPrivacy] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  if (session) {
    return <ActiveSessionPanel session={session} onLogout={logout} />;
  }

  const nextParam = searchParams.get("next");
  const loginHref = nextParam
    ? `/login?next=${encodeURIComponent(nextParam)}`
    : "/login";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await signup({
        name,
        email,
        password,
        passwordConfirm,
        agreedTerms,
        agreedPrivacy,
        marketingOptIn,
      });
      if (!result.ok) {
        setErrorMessage(result.error ?? "회원가입에 실패했습니다.");
        setNoticeMessage(null);
        return;
      }

      setErrorMessage(null);
      setNoticeMessage(null);
      const next = resolveSafeReturnPath(nextParam);
      router.push(next === "/order" || next.startsWith("/order?")
        ? "/onboarding?next=" + encodeURIComponent(next) : "/onboarding");
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleToggleAll(checked: boolean) {
    setAgreedTerms(checked);
    setAgreedPrivacy(checked);
    setMarketingOptIn(checked);
  }

  function handleOpenPolicy(label: string) {
    setErrorMessage(null);
    setNoticeMessage(`${label} 전문은 서버 연동 후 제공될 예정입니다.`);
  }

  return (
    <section className="w-full px-5 py-12 sm:py-16">
      <div className="mx-auto w-full max-w-[400px]">
        <div className="text-center">
          <h1 className="text-[28px] font-black tracking-[-0.03em] text-[#1f1917]">
            회원가입
          </h1>
          <p className="mt-2 text-sm text-[#786b63]">
            실패 없이 고르는 일, 생각보다 간단해요.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-8 space-y-4" noValidate>
          <SignupIdentityFields
            name={name}
            email={email}
            onChangeName={setName}
            onChangeEmail={setEmail}
          />

          <PasswordInput
            id="signup-password"
            label="비밀번호"
            value={password}
            onChange={setPassword}
            placeholder="8자 이상 입력해 주세요"
            autoComplete="new-password"
          />

          <PasswordInput
            id="signup-password-confirm"
            label="비밀번호 확인"
            value={passwordConfirm}
            onChange={setPasswordConfirm}
            placeholder="비밀번호를 한 번 더 입력해 주세요"
            autoComplete="new-password"
          />

          <SignupTerms
            agreedTerms={agreedTerms}
            agreedPrivacy={agreedPrivacy}
            marketingOptIn={marketingOptIn}
            onChangeTerms={setAgreedTerms}
            onChangePrivacy={setAgreedPrivacy}
            onChangeMarketing={setMarketingOptIn}
            onToggleAll={handleToggleAll}
            onOpenPolicy={handleOpenPolicy}
          />

          {errorMessage && (
            <p
              role="alert"
              className="rounded-[6px] border border-[#e8c6c4] bg-danger-soft px-3 py-2 text-xs font-medium text-danger"
            >
              {errorMessage}
            </p>
          )}

          {noticeMessage && (
            <p
              role="status"
              className="rounded-[6px] border border-surface-border bg-[#fafafa] px-3 py-2 text-xs text-foreground-muted"
            >
              {noticeMessage}
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="h-12 w-full cursor-pointer rounded-[6px] bg-brand text-sm font-bold text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? "가입 처리 중..." : "가입하고 시작하기"}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-between border-t border-[#f1eeec] pt-5 text-xs">
          <span className="text-[#786b63]">이미 계정이 있으신가요?</span>
          <Link
            href={loginHref}
            className="whitespace-nowrap font-bold text-[#1f1917] underline underline-offset-4 hover:text-brand"
          >
            로그인
          </Link>
        </div>
      </div>
    </section>
  );
}

function SignupIdentityFields({
  name,
  email,
  onChangeName,
  onChangeEmail,
}: {
  name: string;
  email: string;
  onChangeName: (value: string) => void;
  onChangeEmail: (value: string) => void;
}) {
  return (
    <>
      <div>
        <label
          htmlFor="signup-name"
          className="mb-1.5 block text-xs font-bold text-[#332a26]"
        >
          이름 (닉네임)
        </label>
        <input
          id="signup-name"
          type="text"
          autoComplete="name"
          value={name}
          onChange={(event) => onChangeName(event.target.value)}
          placeholder="보호자 이름을 입력해 주세요"
          className="h-11 w-full rounded-[6px] border border-surface-border bg-[#f8f4f0]/60 px-3.5 text-sm text-[#1f1917] placeholder:text-[#9c8f87] transition focus:border-[#1f1917] focus:bg-white focus:outline-none"
        />
      </div>

      <div>
        <label
          htmlFor="signup-email"
          className="mb-1.5 block text-xs font-bold text-[#332a26]"
        >
          이메일
        </label>
        <input
          id="signup-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => onChangeEmail(event.target.value)}
          placeholder="name@example.com"
          className="h-11 w-full rounded-[6px] border border-surface-border bg-[#f8f4f0]/60 px-3.5 text-sm text-[#1f1917] placeholder:text-[#9c8f87] transition focus:border-[#1f1917] focus:bg-white focus:outline-none"
        />
      </div>
    </>
  );
}
