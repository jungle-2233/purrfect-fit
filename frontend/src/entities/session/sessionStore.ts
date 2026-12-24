import type { MockPetProfile } from "@/entities/pet/types";
import type {
  AuthProvider,
  AuthState,
  LoginResult,
  SignupPayload,
  SocialAuthProvider,
} from "./types";

const STORAGE_KEY = "purrfect-fit-mock-auth-v1";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SOCIAL_PROFILES: Record<SocialAuthProvider, { email: string; displayName: string }> = {
  kakao: { email: "kakao.user@example.com", displayName: "카카오 회원" },
  naver: { email: "naver.user@example.com", displayName: "네이버 회원" },
  google: { email: "google.user@example.com", displayName: "Google 회원" },
};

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
  session: null,
  pets: INITIAL_DEMO_PETS,
};

type StorageKind = "session" | "local";

let memoryState: AuthState = DEFAULT_STATE;
let activeStorage: StorageKind = "session";
let hydratedFromStorage = false;
const listeners = new Set<() => void>();

function emitChange() {
  listeners.forEach((listener) => listener());
}

function getStorage(kind: StorageKind): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function clearStorageKey(kind: StorageKind) {
  try {
    getStorage(kind)?.removeItem(STORAGE_KEY);
  } catch {
    // 브라우저 저장소 접근이 제한된 환경에서도 메모리 상태는 유지한다.
  }
}

function readStoredAuthState(kind: StorageKind): AuthState | null {
  const storage = getStorage(kind);
  if (!storage) {
    return null;
  }

  let raw: string | null = null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }

  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as AuthState;
    if (parsed && Array.isArray(parsed.pets)) {
      return parsed;
    }
  } catch {
    clearStorageKey(kind);
  }

  return null;
}

function writeStateToSingleStorage(next: AuthState, target: StorageKind) {
  memoryState = next;
  activeStorage = target;

  const other: StorageKind = target === "local" ? "session" : "local";
  clearStorageKey(other);

  try {
    getStorage(target)?.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 저장소 용량 초과나 차단 시에도 현재 탭의 로그인 흐름은 유지한다.
  }

  emitChange();
}

// 불변식: writeStateToSingleStorage가 항상 반대편 저장소를 비워 단일 저장소만 유지한다.
// 따라서 sessionStorage에 값이 있으면 localStorage의 로그인 상태를 가리지 않는다는 전제로 우선 읽는다.
function ensureHydrated() {
  if (hydratedFromStorage || typeof window === "undefined") {
    return;
  }

  hydratedFromStorage = true;

  const sessionSaved = readStoredAuthState("session");
  if (sessionSaved) {
    memoryState = sessionSaved;
    activeStorage = "session";
    return;
  }

  const localSaved = readStoredAuthState("local");
  if (localSaved) {
    memoryState = localSaved;
    activeStorage = "local";
  }
}

function deriveDisplayNameFromEmail(email: string): string {
  const localPart = email.split("@")[0]?.trim();
  return localPart || "회원";
}

function buildMockUserId(provider: AuthProvider, email: string): string {
  return provider === "email" ? `email:${email}` : `social:${provider}`;
}

export function subscribeAuth(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAuthSnapshot(): AuthState {
  ensureHydrated();
  return memoryState;
}

export function getAuthServerSnapshot(): AuthState {
  return DEFAULT_STATE;
}

// BE 인증 API 연동 전까지는 형식 검증만 수행하고, 입력한 이메일로 세션을 시작한다.
export function loginWithEmail(
  email: string,
  password: string,
  rememberMe = false,
): LoginResult {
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

  const nextState: AuthState = {
    ...memoryState,
    session: {
      userId: buildMockUserId("email", normalizedEmail),
      email: normalizedEmail,
      displayName: deriveDisplayNameFromEmail(normalizedEmail),
      provider: "email",
      activePetId: memoryState.pets[0]?.petId ?? null,
    },
  };

  writeStateToSingleStorage(nextState, rememberMe ? "local" : "session");
  return { ok: true };
}

export function signupWithEmail(payload: SignupPayload): LoginResult {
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

  if (payload.password !== payload.passwordConfirm) {
    return { ok: false, error: "비밀번호가 일치하지 않습니다." };
  }

  if (!payload.agreedTerms || !payload.agreedPrivacy) {
    return { ok: false, error: "필수 약관에 동의해 주세요." };
  }

  const nextState: AuthState = {
    ...memoryState,
    session: {
      userId: buildMockUserId("email", normalizedEmail),
      email: normalizedEmail,
      displayName,
      provider: "email",
      marketingOptIn: payload.marketingOptIn,
      activePetId: memoryState.pets[0]?.petId ?? null,
    },
  };

  writeStateToSingleStorage(nextState, payload.rememberMe ? "local" : "session");
  return { ok: true };
}

export function loginWithSocial(
  provider: SocialAuthProvider,
  rememberMe = false,
): LoginResult {
  const profile = SOCIAL_PROFILES[provider];
  const nextState: AuthState = {
    ...memoryState,
    session: {
      userId: buildMockUserId(provider, profile.email),
      email: profile.email,
      displayName: profile.displayName,
      provider,
      activePetId: memoryState.pets[0]?.petId ?? null,
    },
  };

  writeStateToSingleStorage(nextState, rememberMe ? "local" : "session");
  return { ok: true };
}

export function logoutMockSession() {
  writeStateToSingleStorage(
    {
      ...memoryState,
      session: null,
    },
    "session",
  );
}

export function selectActivePet(petId: string | null) {
  if (!memoryState.session) {
    return;
  }

  writeStateToSingleStorage(
    {
      ...memoryState,
      session: { ...memoryState.session, activePetId: petId },
    },
    activeStorage,
  );
}

export function updatePetProfile(
  petId: string,
  updater: (pet: MockPetProfile) => MockPetProfile,
) {
  writeStateToSingleStorage(
    {
      ...memoryState,
      pets: memoryState.pets.map((pet) => (pet.petId === petId ? updater(pet) : pet)),
    },
    activeStorage,
  );
}

export function restorePetSnapshot(snapshot: MockPetProfile) {
  writeStateToSingleStorage(
    {
      ...memoryState,
      pets: memoryState.pets.map((pet) => (pet.petId === snapshot.petId ? snapshot : pet)),
    },
    activeStorage,
  );
}
