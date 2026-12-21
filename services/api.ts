import type {
  DashboardStats,
  DriveImportJob,
  DriveStatus,
  EventFormPayload,
  EventItem,
  GooglePhotosStatus,
  HealthStatus,
} from "@/types";

const API_BASE = (
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000"
).replace(/\/$/, "");

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  accessToken?: string
): Promise<T> {
  const headers = new Headers(options.headers);
  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      cache: "no-store",
    });
  } catch {
    throw new ApiError(
      `Unable to reach shared backend API at ${API_BASE}. Make sure FastAPI is running.`,
      0
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const detail =
      payload && typeof payload === "object" && "detail" in payload
        ? String((payload as { detail: unknown }).detail)
        : `Request failed with status ${response.status}.`;
    throw new ApiError(detail, response.status);
  }

  return payload as T;
}

/** Admin-only API client. Every protected call requires a Supabase Auth JWT. */
export const adminApi = {
  health: () => request<HealthStatus>("/api/health"),

  getDashboardStats: (token: string) =>
    request<DashboardStats>("/api/admin/dashboard/stats", {}, token),
  listEvents: (token: string) =>
    request<EventItem[]>("/api/admin/events", {}, token),
  createEvent: (token: string, payload: EventFormPayload) =>
    request<EventItem>(
      "/api/admin/events",
      { method: "POST", body: JSON.stringify(payload) },
      token
    ),
  updateEvent: (
    token: string,
    eventId: string,
    payload: Partial<EventFormPayload>
  ) =>
    request<EventItem>(
      `/api/admin/events/${encodeURIComponent(eventId)}`,
      { method: "PATCH", body: JSON.stringify(payload) },
      token
    ),
  deleteEvent: (token: string, eventId: string) =>
    request<void>(
      `/api/admin/events/${encodeURIComponent(eventId)}`,
      { method: "DELETE" },
      token
    ),
  getDriveStatus: (token: string) =>
    request<DriveStatus>("/api/admin/drive/status", {}, token),
  getDriveAuthUrl: (token: string) =>
    request<{ authorization_url: string }>("/api/admin/drive/auth-url", {}, token),
  startDriveImport: (
    token: string,
    payload: { event_id: string; drive_folder_id: string; batch_size?: number }
  ) =>
    request<DriveImportJob>(
      "/api/admin/drive/import",
      { method: "POST", body: JSON.stringify(payload) },
      token
    ),
  getGooglePhotosStatus: (token: string) =>
    request<GooglePhotosStatus>("/api/admin/photos/status", {}, token),
  startGooglePhotosImport: (
    token: string,
    payload: { event_id: string; album_url: string }
  ) =>
    request<DriveImportJob>(
      "/api/admin/photos/import",
      { method: "POST", body: JSON.stringify(payload) },
      token
    ),
  getGooglePhotosJob: (token: string, jobId: string) =>
    request<DriveImportJob>(
      `/api/admin/photos/jobs/${encodeURIComponent(jobId)}`,
      {},
      token
    ),
  listGooglePhotosJobs: (token: string, eventId: string) =>
    request<DriveImportJob[]>(
      `/api/admin/photos/jobs?event_id=${encodeURIComponent(eventId)}`,
      {},
      token
    ),
};
