type RequestOptions = {
  params?: Record<string, string | number | boolean | null | undefined>;
};

type ApiResponse<T> = {
  data: T;
};

const baseURL = "http://localhost:5000/api";
const tokenKey = "freight_job_access_token";

export function getAccessToken() {
  return localStorage.getItem(tokenKey);
}

export function setAccessToken(token: string) {
  localStorage.setItem(tokenKey, token);
}

export function clearAccessToken() {
  localStorage.removeItem(tokenKey);
}

function buildUrl(path: string, params?: RequestOptions["params"]) {
  const url = new URL(`${baseURL}${path}`);

  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  return url.toString();
}

async function request<T>(path: string, init?: RequestInit & RequestOptions): Promise<ApiResponse<T>> {
  const token = getAccessToken();
  let response: Response;

  try {
    response = await fetch(buildUrl(path, init?.params), {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init?.headers
      }
    });
  } catch {
    throw new Error("No response available. Please try again.");
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(data?.message || "No response available. Please try again.");
  }

  if (data === null || data === undefined) {
    throw new Error("No response available. Please try again.");
  }

  return { data };
}

export const api = {
  get: <T = unknown>(path: string, options?: RequestOptions) => request<T>(path, options),
  post: <T = unknown>(path: string, body: unknown, options?: RequestInit & RequestOptions) =>
    request<T>(path, { ...options, method: "POST", body: JSON.stringify(body) }),
  put: <T = unknown>(path: string, body: unknown, options?: RequestInit & RequestOptions) =>
    request<T>(path, { ...options, method: "PUT", body: JSON.stringify(body) })
};
