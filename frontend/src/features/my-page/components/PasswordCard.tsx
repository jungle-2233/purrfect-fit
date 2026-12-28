"use client";

import { useState, type FormEvent } from "react";
import { Card, ErrorText } from "@/components/Card";
import { LoginAgain } from "@/components/LoginAgain";
import { TextField } from "@/components/TextField";
import { changePasswordApi } from "@/entities/session/authApi";
import { ApiError } from "@/lib/apiClient";
import { passwordErrors, type PasswordForm } from "../memberInfo";

const EMPTY: PasswordForm = { current: "", next: "", confirm: "" };

const fields = [
  { key: "current", label: "지금 비밀번호", autoComplete: "current-password" },
  { key: "next", label: "새 비밀번호 (8자 이상)", autoComplete: "new-password" },
  { key: "confirm", label: "새 비밀번호 확인", autoComplete: "new-password" },
] as const;

export function PasswordCard() {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Partial<PasswordForm>>({});
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "failed" | "loggedOut">("idle");

  async function save(event: FormEvent) {
    event.preventDefault();
    if (status === "saving") return;
    const found = passwordErrors(form);
    setErrors(found);
    setStatus("idle");
    if (Object.keys(found).length > 0) return;
    setStatus("saving");
    try {
      await changePasswordApi(form.current, form.next);
      setForm(EMPTY);
      setStatus("saved");
    } catch (error) {
      const code = error instanceof ApiError ? error.status : null;
      if (code === 400) setErrors({ current: (error as ApiError).message });
      setStatus(code === 400 ? "idle" : code === 401 ? "loggedOut" : "failed");
    }
  }

  return (
    <Card title="비밀번호 바꾸기">
      <form onSubmit={save} noValidate>
        <div className="grid max-w-[420px] gap-4">
          {fields.map(({ key, label, autoComplete }) => (
            <div key={key} className="grid gap-1.5">
              <TextField
                id={`password-${key}`}
                label={label}
                type="password"
                autoComplete={autoComplete}
                value={form[key]}
                error={errors[key]}
                onChange={(value) => {
                  if (status === "saving") return;
                  setForm({ ...form, [key]: value });
                  setErrors({ ...errors, [key]: undefined });
                  setStatus("idle");
                }}
              />
              <ErrorText id={`password-${key}-error`}>{errors[key]}</ErrorText>
            </div>
          ))}
          <button
            type="submit"
            aria-disabled={status === "saving"}
            className="h-12 cursor-pointer justify-self-start rounded-[14px] bg-(--brand) px-7 text-sm font-bold text-white aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
          >
            {status === "saving" ? "바꾸는 중..." : "비밀번호 바꾸기"}
          </button>
        </div>
        <p role="status" className="mt-3 text-[13px]">
          {status === "saved" && "비밀번호를 바꿨어요. 다른 기기에서는 로그아웃돼요."}
          {status === "failed" && "비밀번호를 바꾸지 못했어요. 다시 눌러 주세요."}
          {status === "loggedOut" && <LoginAgain />}
        </p>
      </form>
    </Card>
  );
}
