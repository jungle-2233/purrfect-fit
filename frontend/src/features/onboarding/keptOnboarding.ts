import type { OnboardingDraft, OnboardingScreen } from "./types";

type Kept = { screen: OnboardingScreen; draft: OnboardingDraft };

// shortcut: 메모리에만 두어서 로그인 화면을 새로고침하면 사라진다. 다른 사이트로 갔다 오는 소셜 로그인이 붙으면 sessionStorage로 옮긴다.
let kept: Kept | null = null;

/** 로그인하고 돌아왔을 때 이어서 쓰도록 적던 내용과 화면을 맡아 둔다. null이면 비운다. */
export function keepOnboarding(next: Kept | null) {
  kept = next;
}

export function keptOnboarding(): Kept | null {
  return kept;
}
