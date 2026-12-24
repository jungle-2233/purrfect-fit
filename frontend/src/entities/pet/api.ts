import type { DogProfile } from "./types";

// shortcut: 백엔드가 없어 이 브라우저에만 저장한다. 강아지 API가 생기면 이 파일의 두 함수만 바꾼다.
const STORAGE_KEY = "dog-profile";
/** 프로필을 저장하면 헤더 사진처럼 이미 떠 있는 화면에도 알린다. */
export const DOG_PROFILE_CHANGE = "dog-profile-change";

export async function fetchDogProfile(): Promise<DogProfile | null> {
  const saved = localStorage.getItem(STORAGE_KEY);
  return saved ? (JSON.parse(saved) as DogProfile) : null;
}

export async function saveDogProfile(profile: DogProfile): Promise<void> {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  window.dispatchEvent(new Event(DOG_PROFILE_CHANGE));
}
