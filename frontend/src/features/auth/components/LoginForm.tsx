"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { DEMO_ACCOUNT } from "@/entities/session/sessionStore";
import { useMockSession } from "@/entities/session/useMockSession";

export function LoginForm() {
  const router = useRouter();
  const { session, login, logout } = useMockSession();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = login(email, password);
    if (!result.ok) {
      setErrorMessage(result.error ?? "로그인에 실패했습니다.");
      return;
    }

    setErrorMessage(null);
    router.push("/");
  }

  function handleFillDemo() {
    setEmail(DEMO_ACCOUNT.email);
    setPassword(DEMO_ACCOUNT.password);
    setErrorMessage(null);
  }

  return (
    <section className="mx-auto w-full max-w-md px-4 py-12">
      <div className="rounded-3xl border border-surface-border bg-surface p-7 shadow-sm">
        <span className="inline-block rounded-full bg-warn-soft px-3 py-1 text-xs font-medium text-warn">
          예시 데이터 · Mock 세션 (#6-1)
        </span>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-foreground">
          로그인
        </h1>
        <p className="mt-1.5 text-sm text-foreground-muted">
          실제 인증·DB 연동 전 화면 전환 탐색용 로그인입니다.
        </p>

        {session ? (
          <div className="mt-6 space-y-4 rounded-2xl bg-surface-muted p-4 text-sm">
            <p className="font-medium text-foreground">
              현재 {session.displayName} ({session.email}) 상태로 로그인되어 있습니다.
            </p>
            <div className="flex gap-2">
              <Link
                href="/"
                className="flex-1 rounded-xl bg-brand px-4 py-2.5 text-center font-medium text-white hover:bg-brand-hover"
              >
                추천 화면으로
              </Link>
              <button
                type="button"
                onClick={logout}
                className="rounded-xl border border-surface-border bg-surface px-4 py-2.5 font-medium text-foreground hover:bg-brand-soft"
              >
                로그아웃
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="login-email" className="block text-sm font-medium text-foreground">
                이메일
              </label>
              <input
                id="login-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="demo@purrfect.test"
                className="mt-1.5 w-full rounded-xl border border-surface-border bg-white px-3.5 py-2.5 text-sm text-foreground outline-none focus:border-brand"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-medium text-foreground">
                비밀번호
              </label>
              <input
                id="login-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="비밀번호 입력"
                className="mt-1.5 w-full rounded-xl border border-surface-border bg-white px-3.5 py-2.5 text-sm text-foreground outline-none focus:border-brand"
              />
            </div>

            {errorMessage && (
              <p
                role="alert"
                className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger"
              >
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              className="w-full rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-hover"
            >
              로그인
            </button>

            <button
              type="button"
              onClick={handleFillDemo}
              className="w-full rounded-xl border border-surface-border bg-surface-muted px-4 py-2 text-xs font-medium text-foreground-muted hover:bg-brand-soft"
            >
              테스트 계정 자동 채우기 ({DEMO_ACCOUNT.email})
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
