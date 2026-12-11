const API_BASE_URL = import.meta.env.VITE_API_URL || "/api";

export interface UploadProgress {
  percentage: number;
  loaded: number;
  total: number;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });

  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const message =
      typeof payload === "object" &&
      payload !== null &&
      "error" in payload &&
      typeof payload.error === "string"
        ? payload.error
        : "The request could not be completed.";
    throw new ApiError(message, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function apiUpload<T>(
  path: string,
  body: FormData,
  options: {
    signal?: AbortSignal;
    onProgress?: (progress: UploadProgress) => void;
    onUploadComplete?: () => void;
  } = {},
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const request = new XMLHttpRequest();
    let settled = false;

    const cleanup = () => {
      options.signal?.removeEventListener("abort", abort);
    };
    const finish = (callback: () => void) => {
      if (!settled) {
        settled = true;
        cleanup();
        callback();
      }
    };
    const abort = () => request.abort();

    if (options.signal?.aborted) {
      reject(new DOMException("Upload canceled.", "AbortError"));
      return;
    }

    request.open("POST", `${API_BASE_URL}${path}`);
    request.withCredentials = true;
    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && event.total > 0) {
        options.onProgress?.({
          percentage: Math.round((event.loaded / event.total) * 100),
          loaded: event.loaded,
          total: event.total,
        });
      }
    });
    request.upload.addEventListener("load", () => {
      options.onUploadComplete?.();
    });
    request.addEventListener("load", () => {
      let payload: unknown;
      try {
        payload = request.responseText ? JSON.parse(request.responseText) : null;
      } catch {
        payload = null;
      }

      if (request.status < 200 || request.status >= 300) {
        const message =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "The request could not be completed.";
        finish(() => reject(new ApiError(message, request.status)));
        return;
      }

      finish(() => resolve(payload as T));
    });
    request.addEventListener("error", () => {
      finish(() => reject(new Error("The upload could not reach the server.")));
    });
    request.addEventListener("abort", () => {
      finish(() => reject(new DOMException("Upload canceled.", "AbortError")));
    });
    options.signal?.addEventListener("abort", abort, { once: true });
    request.send(body);
  });
}
