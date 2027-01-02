import { cancelGuestMerge, mergeGuestCart } from "@/entities/cart/guestCart";
import type { MockPetProfile } from "@/entities/pet/types";
import { ApiError } from "@/lib/apiClient";
import {
  fetchCurrentUser,
  loginWithEmailApi,
  logoutApi,
  signupWithEmailApi,
  updateMemberInfoApi,
  type AuthUserDto,
} from "./authApi";
import { clearPrivateDrafts } from "./privateDraft";
import type {
  AuthState,
  LoginResult,
  MemberInfoChange,
  SignupPayload,
  SocialAuthProvider,
} from "./types";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

export const INITIAL_DEMO_PETS: MockPetProfile[] = [
  {
    petId: "pet-kong",
    name: "콩이",
    breed: "말티즈",
    ageYears: 7,
    weightKg: 4.2,
    chestCm: 38,
    backLengthCm: 27,
    confirmedAllergens: ["닭"],
    preferences: ["부드러운 식감"],
    missingMeasurements: ["배 길이"],
  },
  {
    petId: "pet-bori",
    name: "보리",
    breed: "푸들",
    ageYears: 3,
    weightKg: 5.4,
    chestCm: 42,
    backLengthCm: null,
    confirmedAllergens: [],
    preferences: [],
    missingMeasurements: ["등 길이", "배 길이"],
  },
];

const DEFAULT_STATE: AuthState = {
  restoring: true,
  session: null,
  pets: INITIAL_DEMO_PETS,
};

let memoryState: AuthState = DEFAULT_STATE;
let hydratedFromServer = false;
let sessionEpoch = 0;
const listeners = new Set<() => void>();

function emitChange() {
  listeners.forEach((listener) => listener());
}

function setSessionState(next: AuthState, options: { bumpEpoch?: boolean } = {}) {
  if (options.bumpEpoch) {
    sessionEpoch += 1;
  }
  const changed = memoryState.session?.userId !== next.session?.userId;
  memoryState = changed ? { ...next, restoring: false, cartMerge: undefined } : next;
  if (changed && next.session) void retryCartMerge();
  else emitChange();
}

export async function retryCartMerge() {
  const userId = memoryState.session?.userId;
  if (!userId || memoryState.cartMerge?.status === "pending") return;
  const epoch = sessionEpoch;
  const active = () => epoch === sessionEpoch && userId === memoryState.session?.userId;
  setSessionState({ ...memoryState, cartMerge: { status: "pending" } });
  const result = await mergeGuestCart(userId, undefined, active);
  if (!active()) return;
  const cartMerge = result.status === "empty" ? undefined :
    result.status === "merged" ? { status: "merged" as const } : result;
  setSessionState({ ...memoryState, cartMerge });
  return result.status;
}

export function cancelCartMerge() {
  const userId = memoryState.session?.userId;
  if (!userId || memoryState.cartMerge?.status !== "failed") return;
  if (cancelGuestMerge(userId)) {
    setSessionState({ ...memoryState, cartMerge: undefined });
    return;
  }
  setSessionState({ ...memoryState, cartMerge: {
    status: "failed", message: "진행 중인 병합이나 회원 저장 기록을 확인할 수 없어 취소하지 못했어요. 저장 설정을 확인하고 다시 시도해 주세요.",
  } });
}

export function dismissCartMerge() {
  if (memoryState.cartMerge?.status === "merged") {
    setSessionState({ ...memoryState, cartMerge: undefined });
  }
}

function toUserSession(user: AuthUserDto) {
  return {
    userId: user.userId,
    email: user.email,
    displayName: user.displayName,
    accountType: user.accountType,
    provider: "email" as const,
    marketingOptIn: user.marketingOptIn,
    activePetId: memoryState.pets[0]?.petId ?? null,
  };
}

function toErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.message) {
    return error.message;
  }
  return fallback;
}

function ensureHydratedFromServer() {
  if (hydratedFromServer || typeof window === "undefined") {
    return;
  }

  hydratedFromServer = true;
  const requestEpoch = sessionEpoch;
  void fetchCurrentUser()
    .then((user) => {
      // 요청 도중 로그인/로그아웃이 일어났다면 늦게 도착한 응답은 무시한다.
      if (requestEpoch !== sessionEpoch) {
        return;
      }
      setSessionState({
        ...memoryState,
        session: toUserSession(user),
      });
    })
    .catch(() => {
      if (requestEpoch === sessionEpoch) setSessionState({ ...memoryState, restoring: false });
    });
}

export function subscribeAuth(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAuthSnapshot(): AuthState {
  ensureHydratedFromServer();
  return memoryState;
}

export function getAuthServerSnapshot(): AuthState {
  return DEFAULT_STATE;
}

export async function loginWithEmail(
  email: string,
  password: string,
  rememberMe = false,
): Promise<LoginResult> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) {
    return { ok: false, error: "이메일을 입력해 주세요." };
  }

  if (!EMAIL_PATTERN.test(normalizedEmail)) {
    return { ok: false, error: "이메일 형식을 확인해 주세요." };
  }

  if (!password) {
    return { ok: false, error: "비밀번호를 입력해 주세요." };
  }

  try {
    const user = await loginWithEmailApi(normalizedEmail, password, rememberMe);
    setSessionState(
      {
        ...memoryState,
        session: toUserSession(user),
      },
      { bumpEpoch: true },
    );
    return { ok: true, accountType: user.accountType };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error, "로그인에 실패했습니다.") };
  }
}

export async function signupWithEmail(payload: SignupPayload): Promise<LoginResult> {
  const displayName = payload.name.trim();
  const normalizedEmail = payload.email.trim().toLowerCase();

  if (!displayName) {
    return { ok: false, error: "이름(닉네임)을 입력해 주세요." };
  }

  if (!normalizedEmail) {
    return { ok: false, error: "이메일을 입력해 주세요." };
  }

  if (!EMAIL_PATTERN.test(normalizedEmail)) {
    return { ok: false, error: "이메일 형식을 확인해 주세요." };
  }

  if (!payload.password) {
    return { ok: false, error: "비밀번호를 입력해 주세요." };
  }

  if (payload.password.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, error: `비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상 입력해 주세요.` };
  }

  if (payload.password !== payload.passwordConfirm) {
    return { ok: false, error: "비밀번호가 일치하지 않습니다." };
  }

  if (!payload.agreedTerms || !payload.agreedPrivacy) {
    return { ok: false, error: "필수 약관에 동의해 주세요." };
  }

  try {
    const user = await signupWithEmailApi(payload);
    setSessionState(
      {
        ...memoryState,
        session: toUserSession(user),
      },
      { bumpEpoch: true },
    );
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error, "회원가입에 실패했습니다.") };
  }
}

export function loginWithSocial(
  _provider: SocialAuthProvider,
  _rememberMe = false,
): LoginResult {
  void _provider;
  void _rememberMe;
  return { ok: false, error: "간편 로그인은 준비 중입니다. 이메일로 이용해 주세요." };
}

export function logoutMockSession() {
  setSessionState(
    {
      ...memoryState,
      restoring: false,
      session: null,
    },
    { bumpEpoch: true },
  );
  void logoutApi().catch(() => {
    // 네트워크 오류가 나더라도 화면의 로그인 상태는 먼저 해제한다.
  });
  clearPrivateDrafts();
}

/** 이름과 마케팅 수신 동의를 고친다. 실패하면 ApiError를 그대로 던진다. */
export async function updateMemberInfo(change: MemberInfoChange): Promise<void> {
  const requestEpoch = sessionEpoch;
  const user = await updateMemberInfoApi(change);
  // 저장하는 사이 로그아웃했거나 계정이 바뀌었으면 화면의 로그인 상태를 건드리지 않는다.
  if (requestEpoch !== sessionEpoch || !memoryState.session) {
    return;
  }
  setSessionState({
    ...memoryState,
    session: { ...toUserSession(user), activePetId: memoryState.session.activePetId },
  });
}

export function selectActivePet(petId: string | null) {
  if (!memoryState.session) {
    return;
  }

  setSessionState({
    ...memoryState,
    session: { ...memoryState.session, activePetId: petId },
  });
}

export function updatePetProfile(
  petId: string,
  updater: (pet: MockPetProfile) => MockPetProfile,
) {
  setSessionState({
    ...memoryState,
    pets: memoryState.pets.map((pet) => (pet.petId === petId ? updater(pet) : pet)),
  });
}

export function restorePetSnapshot(snapshot: MockPetProfile) {
  setSessionState({
    ...memoryState,
    pets: memoryState.pets.map((pet) => (pet.petId === snapshot.petId ? snapshot : pet)),
  });
}
