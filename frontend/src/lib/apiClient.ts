export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  skipRefresh?: boolean;
}

let refreshInFlight: Promise<boolean> | null = null;

function resolveApiBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");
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

async function requestRefreshSingleFlight(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = fetch(`${resolveApiBaseUrl()}/api/auth/refresh`, {
      method: "POST",
      credentials: "include",
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null;
      });
  }

  return refreshInFlight;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const { body, skipRefresh = false, headers, ...rest } = options;
  const url = `${resolveApiBaseUrl()}${path}`;
  const requestHeaders = new Headers(headers);

  let serializedBody: BodyInit | undefined;
  if (body !== undefined) {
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

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
