export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  /** FormData면 그대로 보내고, 나머지는 JSON으로 바꿔 보낸다. */
  body?: unknown;
  skipRefresh?: boolean;
}

let refreshInFlight: Promise<boolean> | null = null;

function resolveApiBaseUrl(): string {
  // 화면 서버에는 "지금 주소"가 없어 /api만으로 부를 수 없다. 배포에서는 deploy/compose.yaml이 알려 준다
  const serverUrl = typeof window === "undefined" ? process.env.API_INTERNAL_URL : undefined;
  return (serverUrl || process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");
}

/** 실시간 연결(WebSocket)의 주소. 로그인 쿠키는 브라우저가 함께 보낸다. */
export function socketUrlOf(path: string): string {
  const url = new URL(`${resolveApiBaseUrl()}${path}`, window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

async function readErrorDetail(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { detail?: unknown };
    if (typeof data.detail === "string" && data.detail.trim()) {
      return data.detail;
    }
    if (Array.isArray(data.detail)) {
      return "입력값을 다시 확인해 주세요.";
    }
  } catch {
    // 본문이 JSON이 아닌 에러 응답은 기본 문구로 처리한다.
  }

  return "요청 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.";
}

async function executeRefreshRequest(): Promise<boolean> {
  try {
    const res = await fetch(`${resolveApiBaseUrl()}/api/auth/refresh`, {
      method: "POST",
      credentials: "include",
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function requestRefreshSingleFlight(): Promise<boolean> {
  if (!refreshInFlight) {
    // 같은 출처의 여러 탭이 동시에 /refresh를 호출하지 않도록 Web Locks API로 직렬화한다.
    const runWithCrossTabLock = async (): Promise<boolean> => {
      if (typeof navigator !== "undefined" && navigator.locks?.request) {
        return navigator.locks.request("purrfect-auth-refresh", executeRefreshRequest);
      }
      return executeRefreshRequest();
    };

    refreshInFlight = runWithCrossTabLock().finally(() => {
      refreshInFlight = null;
    });
  }

  return refreshInFlight;
}

/**
 * 3D 강아지 서버처럼 백엔드가 아닌 곳을 부르는 fetch. 기다리는 사이 로그인이 만료됐으면(401) 새로 받고 한 번 더 부른다.
 * 그래도 401이면 그 답을 그대로 준다.
 */
export async function fetchWithLogin(url: string, options?: RequestInit): Promise<Response> {
  const response = await fetch(url, options);
  return response.status === 401 && (await requestRefreshSingleFlight()) ? fetch(url, options) : response;
}

export async function requestApiResponse(
  path: string,
  options: ApiRequestOptions = {},
): Promise<Response> {
  const { body, skipRefresh = false, headers, ...rest } = options;
  const url = `${resolveApiBaseUrl()}${path}`;
  const requestHeaders = new Headers(headers);

  let serializedBody: BodyInit | undefined;
  if (body instanceof FormData) {
    serializedBody = body; // Content-Type은 브라우저가 경계 글자와 함께 넣는다
  } else if (body !== undefined) {
    requestHeaders.set("Content-Type", "application/json");
    serializedBody = JSON.stringify(body);
  }

  const doFetch = () =>
    fetch(url, {
      ...rest,
      headers: requestHeaders,
      body: serializedBody,
      credentials: "include",
    });

  let response = await doFetch();
  if (response.status === 401 && !skipRefresh) {
    const refreshed = await requestRefreshSingleFlight();
    if (refreshed) {
      response = await doFetch();
    }
  }

  if (!response.ok) {
    throw new ApiError(response.status, await readErrorDetail(response));
  }

  return response;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const response = await requestApiResponse(path, options);
  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
