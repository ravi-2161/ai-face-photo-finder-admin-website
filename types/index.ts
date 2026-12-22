export interface HealthStatus {
  status: "ok";
  app: string;
  environment: string;
  supabase_configured: boolean;
  google_drive_configured: boolean;
  google_photos_configured?: boolean;
  face_model_configured: boolean;
  face_model_name: string;
  face_model_version: string;
}

export interface EventItem {
  id: string;
  event_name: string;
  description?: string | null;
  cover_image?: string | null;
  event_date?: string | null;
  drive_folder_id?: string | null;
  public_token: string;
  is_public: boolean;
  photo_count: number;
  processed_count: number;
  face_count: number;
  created_at: string;
}

export interface EventFormPayload {
  event_name: string;
  description?: string;
  cover_image?: string;
  event_date?: string;
  drive_folder_id?: string;
  is_public: boolean;
}

export interface DashboardStats {
  total_events: number;
  total_photos: number;
  total_detected_faces: number;
  total_searches: number;
  total_downloads: number;
  recent_events: EventItem[];
  processing_queue_count: number;
  backend_configured: boolean;
}

export interface DriveStatus {
  configured: boolean;
  connected: boolean;
  status: "not_configured" | "disconnected" | "connected" | "error";
  required_scopes: string;
  message: string;
  google_email?: string | null;
}

export interface GooglePhotosStatus {
  configured: boolean;
  source: string;
  supported_hosts: string[];
  message: string;
}

export interface DriveImportJob {
  job_id: string;
  event_id: string;
  drive_folder_id: string;
  status: "queued" | "running" | "completed" | "partial" | "failed" | "cancelled";
  total_files: number;
  imported_files: number;
  skipped_duplicates: number;
  invalid_files: number;
  failed_files: number;
  faces_detected: number;
  last_error?: string | null;
}
