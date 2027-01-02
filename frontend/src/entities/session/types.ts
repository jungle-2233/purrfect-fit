import type { MockPetProfile } from "@/entities/pet/types";

export type AuthProvider = "email" | "kakao" | "naver" | "google";

export type SocialAuthProvider = Exclude<AuthProvider, "email">;

export const AUTH_PROVIDER_LABELS: Record<AuthProvider, string> = {
  email: "이메일",
  kakao: "카카오",
  naver: "네이버",
  google: "Google",
};

/** 가입할 때 정한다. buyer는 소비자, seller는 판매자 */
export type AccountType = "buyer" | "seller";

export interface MockUserSession {
  userId: string;
  email: string;
  displayName: string;
  accountType: AccountType;
  provider?: AuthProvider;
  marketingOptIn?: boolean;
  activePetId: string | null;
}

export interface SignupPayload {
  name: string;
  email: string;
  password: string;
  passwordConfirm: string;
  agreedTerms: boolean;
  agreedPrivacy: boolean;
  marketingOptIn: boolean;
  accountType: AccountType;
  rememberMe?: boolean;
}

/** 고칠 값만 넣는다. */
export interface MemberInfoChange {
  displayName?: string;
  marketingOptIn?: boolean;
}

export interface AuthState {
  cartMerge?: { status: "pending" | "merged" } | { status: "failed"; message: string };
  restoring?: boolean;
  session: MockUserSession | null;
  pets: MockPetProfile[];
}

export interface LoginResult {
  ok: boolean;
  error?: string;
  /** 로그인한 계정의 종류. 성공했을 때만 있다 */
  accountType?: AccountType;
}
