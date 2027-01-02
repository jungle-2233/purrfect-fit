import type { AccountType } from "@/entities/session/types";

const AUTH_ROUTES = new Set(["/login", "/signup"]);

/**
 * 외부 URL이나 인증 화면 루프를 막고 안전한 내부 경로만 반환한다.
 */
export function resolveSafeReturnPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) {
    return "/pet-agent";
  }

  try {
    const resolved = new URL(raw, "http://localhost");
    if (resolved.origin !== "http://localhost") {
      return "/pet-agent";
    }
  } catch {
    return "/pet-agent";
  }

  const [pathname] = raw.split(/[?#]/, 1);
  if (AUTH_ROUTES.has(pathname)) {
    return "/pet-agent";
  }

  return raw;
}

function isSellerPath(path: string): boolean {
  return /^\/seller(?:[/?#]|$)/.test(path);
}

function isCommunityPath(path: string): boolean {
  return /^\/community(?:[/?#]|$)/.test(path);
}

/** 처음에 골라 둘 회원 종류. 판매자센터에서 왔으면 판매자다. */
export function initialAccountType(type: string | null, next: string | null): AccountType {
  if (type === "buyer" || type === "seller") return type;
  return isSellerPath(resolveSafeReturnPath(next)) ? "seller" : "buyer";
}

/** 판매자는 커뮤니티에서 왔을 때만 보던 화면으로, 그 밖에는 판매자센터로 간다. 소비자는 보던 화면으로 간다. */
export function afterLogin(next: string | null, type: AccountType): string {
  const path = resolveSafeReturnPath(next);
  if (type === "seller") return isSellerPath(path) || isCommunityPath(path) ? path : "/seller";
  return isSellerPath(path) ? "/pet-agent" : path;
}

/** 소비자는 반려견을 등록하고, 주문하다 가입했으면 등록한 뒤 주문서로 돌아간다. */
export function afterSignup(next: string | null, type: AccountType): string {
  const path = afterLogin(next, type);
  if (type === "seller") return isSellerPath(path) ? path : "/seller";
  return /^\/order(?:\?|$)/.test(path) ? `/onboarding?next=${encodeURIComponent(path)}` : "/onboarding";
}

/** 로그인과 회원가입 화면을 오가도 고른 종류와 돌아갈 곳이 남는다. */
export function authHref(page: "/login" | "/signup", next: string | null, type: AccountType): string {
  return `${page}?${new URLSearchParams({ type, ...(next && { next }) })}`;
}
