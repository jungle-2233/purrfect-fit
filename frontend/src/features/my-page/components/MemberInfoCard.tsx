"use client";

import { useState, type FormEvent } from "react";
import { Card, ErrorText } from "@/components/Card";
import { LoginAgain } from "@/components/LoginAgain";
import { TextField } from "@/components/TextField";
import type { MockUserSession } from "@/entities/session/types";
import { useMockSession } from "@/entities/session/useMockSession";
import { ApiError } from "@/lib/apiClient";
import { changedInfo, nameError } from "../memberInfo";

type Status = "idle" | "saving" | "saved" | "failed" | "loggedOut";

export function MemberInfoCard({ session }: { session: MockUserSession }) {
  const { updateMemberInfo } = useMockSession();
  const [name, setName] = useState(session.displayName);
  const [marketingOptIn, setMarketingOptIn] = useState(Boolean(session.marketingOptIn));
  const [status, setStatus] = useState<Status>("idle");

  const error = nameError(name);
  const change = changedInfo(session, name, marketingOptIn);
  const canSave = !error && Object.keys(change).length > 0 && status !== "saving";

  /** 저장하는 동안 고친 값이 저장된 것처럼 보이지 않게 그동안은 고치지 않는다. */
  function edit(apply: () => void) {
    if (status === "saving") return;
    apply();
    setStatus("idle");
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    setStatus("saving");
    try {
      await updateMemberInfo(change);
      setStatus("saved");
    } catch (cause) {
      setStatus(cause instanceof ApiError && cause.status === 401 ? "loggedOut" : "failed");
    }
  }

  return (
    <Card title="회원 정보">
      <form onSubmit={save} noValidate>
        <div className="grid max-w-[420px] gap-4">
          <dl>
            <dt className="mb-1.5 text-xs text-(--sub)">이메일</dt>
            <dd className="text-sm font-bold break-all">{session.email}</dd>
          </dl>
          <div className="grid gap-1.5">
            <TextField
              id="member-name"
              label="이름 (닉네임)"
              value={name}
              error={error}
              onChange={(value) => edit(() => setName(value))}
            />
            <ErrorText id="member-name-error">{error}</ErrorText>
          </div>
          <label className="flex cursor-pointer items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              className="size-5 accent-brand"
              checked={marketingOptIn}
              onChange={(event) => edit(() => setMarketingOptIn(event.target.checked))}
            />
            [선택] 혜택·기획전 알림 수신
          </label>
          <button
            type="submit"
            // disabled로 막으면 저장한 뒤 키보드 초점이 사라진다
            aria-disabled={!canSave}
            className="h-12 cursor-pointer justify-self-start rounded-[14px] bg-(--brand) px-7 text-sm font-bold text-white aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
          >
            {status === "saving" ? "저장하는 중..." : "저장하기"}
          </button>
        </div>
        <p role="status" className="mt-3 text-[13px]">
          {status === "saved" && "저장했어요."}
          {status === "failed" && "저장하지 못했어요. 다시 눌러 주세요."}
          {status === "loggedOut" && <LoginAgain />}
        </p>
      </form>
    </Card>
  );
}
