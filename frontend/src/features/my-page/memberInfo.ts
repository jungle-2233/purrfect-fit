import type { MemberInfoChange, MockUserSession } from "@/entities/session/types";

const MAX_NAME = 60; // 회원가입과 같다

export function nameError(name: string): string | undefined {
  const length = [...name.trim()].length;
  if (length === 0) return "이름(닉네임)을 입력해 주세요.";
  if (length > MAX_NAME) return `이름은 ${MAX_NAME}자까지 쓸 수 있어요.`;
}

/** 지금 값과 다른 것만 고른다. 다른 탭에서 바꾼 값을 옛 값으로 되돌리지 않기 위해서다. */
export function changedInfo(saved: MockUserSession, name: string, marketingOptIn: boolean): MemberInfoChange {
  const change: MemberInfoChange = {};
  if (name.trim() !== saved.displayName) change.displayName = name.trim();
  if (marketingOptIn !== Boolean(saved.marketingOptIn)) change.marketingOptIn = marketingOptIn;
  return change;
}

const MIN_PASSWORD = 8; // 회원가입과 같다
const MAX_PASSWORD = 128;

export type PasswordForm = { current: string; next: string; confirm: string };

export function passwordErrors({ current, next, confirm }: PasswordForm): Partial<PasswordForm> {
  const errors: Partial<PasswordForm> = {};
  const length = [...next].length;
  if (!current) errors.current = "지금 비밀번호를 입력해 주세요.";
  if (length < MIN_PASSWORD) errors.next = `새 비밀번호는 ${MIN_PASSWORD}자 이상 입력해 주세요.`;
  else if (length > MAX_PASSWORD) errors.next = `새 비밀번호는 ${MAX_PASSWORD}자까지 쓸 수 있어요.`;
  else if (next === current) errors.next = "지금과 다른 비밀번호를 입력해 주세요.";
  if (next !== confirm) errors.confirm = "새 비밀번호와 똑같이 입력해 주세요.";
  return errors;
}
