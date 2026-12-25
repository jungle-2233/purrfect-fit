const AUTH_ROUTES = new Set(["/login", "/signup"]);

/**
 * 외부 URL이나 인증 화면 루프를 막고 안전한 내부 경로만 반환한다.
 */
export function resolveSafeReturnPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) {
    return "/";
  }

  try {
    const resolved = new URL(raw, "http://localhost");
    if (resolved.origin !== "http://localhost") {
      return "/";
    }
  } catch {
    return "/";
  }

  const [pathname] = raw.split(/[?#]/, 1);
  if (AUTH_ROUTES.has(pathname)) {
    return "/";
  }

  return raw;
}
