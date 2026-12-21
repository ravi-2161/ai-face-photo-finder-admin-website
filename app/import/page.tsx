"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  HardDriveDownload,
  Images,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  CheckCircle2,
  FolderOpen,
  QrCode,
  ExternalLink,
  Clock,
  XCircle,
  Loader2,
} from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { adminApi } from "@/services/api";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { useToast } from "@/hooks/useToast";
import type {
  DriveImportJob,
  DriveStatus,
  EventItem,
  GooglePhotosStatus,
} from "@/types";

const driveWorkflowSteps = [
  "Connect Google account with least-privilege drive.readonly OAuth scope.",
  "Select an authorized Drive folder containing JPG, JPEG, PNG, or WEBP event photos.",
  "Retrieve paginated file metadata and skip duplicates (Drive file ID + SHA-256).",
  "Download batches securely into private Supabase Storage.",
  "Run background thumbnail generation & AI face embedding indexing.",
  "Monitor progress, handle failed downloads, and retry interrupted batches.",
];

const photosWorkflowSteps = [
  "Open the album in Google Photos, tap Share, and create a link with 'Anyone with the link'.",
  "Paste the shared album link here (photos.app.goo.gl/... or photos.google.com/share/...).",
  "Album photos are downloaded at bounded resolution — public videos are skipped automatically.",
  "Images are validated and stored privately in Supabase Storage with SHA-256 dedupe.",
  "Faces are detected with dlib and 128-d embeddings are indexed for selfie search.",
  "Visitors scan the event QR code, upload a selfie, and instantly find matching photos.",
];

const ACTIVE_JOB_STATUSES = new Set(["queued", "running"]);

function looksLikeGooglePhotosUrl(value?: string | null): boolean {
  if (!value) return false;
  return /photos\.app\.goo\.gl|photos\.google\.com\/share/i.test(value);
}

export default function AdminImportPage() {
  const { showToast } = useToast();
  const [tab, setTab] = useState<"photos" | "drive">("photos");
  const [token, setToken] = useState<string | null>(null);

  const [driveStatus, setDriveStatus] = useState<DriveStatus | null>(null);
  const [photosStatus, setPhotosStatus] = useState<GooglePhotosStatus | null>(null);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [selectedEventId, setSelectedEventId] = useState("");
  const [albumUrl, setAlbumUrl] = useState("");
  const [folderId, setFolderId] = useState("");
  const [activeJob, setActiveJob] = useState<DriveImportJob | null>(null);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);

  const autoFilledAlbumRef = useRef<string | null>(null);

  const refreshEvents = async (accessToken: string) => {
    try {
      const list = await adminApi.listEvents(accessToken);
      setEvents(list);
      return list;
    } catch {
      return [];
    }
  };

  useEffect(() => {
    let active = true;
    async function load() {
      const supabase = getSupabaseBrowserClient();
      const accessToken = supabase
        ? (await supabase.auth.getSession()).data.session?.access_token ?? null
        : null;
      if (!accessToken) {
        if (active) setLoading(false);
        return;
      }
      if (!active) return;
      setToken(accessToken);

      const [driveRes, photosRes, eventsRes] = await Promise.allSettled([
        adminApi.getDriveStatus(accessToken),
        adminApi.getGooglePhotosStatus(accessToken),
        adminApi.listEvents(accessToken),
      ]);
      if (!active) return;

      if (driveRes.status === "fulfilled") setDriveStatus(driveRes.value);
      if (photosRes.status === "fulfilled") setPhotosStatus(photosRes.value);

      if (eventsRes.status === "fulfilled") {
        const list = eventsRes.value;
        setEvents(list);
        const preferred =
          list.find((ev) => looksLikeGooglePhotosUrl(ev.drive_folder_id)) ?? list[0];
        if (preferred) {
          setSelectedEventId(preferred.id);
          if (looksLikeGooglePhotosUrl(preferred.drive_folder_id)) {
            setAlbumUrl(preferred.drive_folder_id ?? "");
            autoFilledAlbumRef.current = preferred.drive_folder_id ?? null;
          }
        }
      }

      // Resume showing the latest album import job for the selected event.
      const firstEvent =
        eventsRes.status === "fulfilled"
          ? eventsRes.value.find((ev) => looksLikeGooglePhotosUrl(ev.drive_folder_id)) ??
            eventsRes.value[0]
          : null;
      if (firstEvent) {
        try {
          const jobs = await adminApi.listGooglePhotosJobs(accessToken, firstEvent.id);
          if (active && jobs.length > 0) setActiveJob(jobs[0]);
        } catch {
          // Non-fatal: jobs list is optional on load
        }
      }

      if (active) setLoading(false);
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  // Poll the active album import job every 2 seconds while queued/running.
  useEffect(() => {
    if (!token || !activeJob || !ACTIVE_JOB_STATUSES.has(activeJob.status)) return;
    const jobId = activeJob.job_id;
    let stopped = false;

    const interval = window.setInterval(async () => {
      try {
        const updated = await adminApi.getGooglePhotosJob(token, jobId);
        if (stopped) return;
        setActiveJob(updated);
        if (!ACTIVE_JOB_STATUSES.has(updated.status)) {
          window.clearInterval(interval);
          if (updated.status === "completed") {
            showToast(
              `Google Photos import completed: ${updated.imported_files} photos indexed.`,
              "success"
            );
          } else if (updated.status === "partial") {
            showToast(
              `Import finished with warnings: ${updated.imported_files} indexed, ${updated.failed_files} failed.`,
              "info"
            );
          } else if (updated.status === "failed") {
            showToast(
              updated.last_error ?? "Google Photos import failed.",
              "error"
            );
          }
          await refreshEvents(token);
        }
      } catch {
        // Keep polling quietly on transient network errors.
      }
    }, 2000);

    return () => {
      stopped = true;
      window.clearInterval(interval);
    };
  }, [token, activeJob, showToast]);

  const handleEventChange = (eventId: string) => {
    setSelectedEventId(eventId);
    const ev = events.find((item) => item.id === eventId);
    const sourceUrl = ev?.drive_folder_id ?? "";
    if (looksLikeGooglePhotosUrl(sourceUrl)) {
      setAlbumUrl(sourceUrl);
      autoFilledAlbumRef.current = sourceUrl;
    } else if (autoFilledAlbumRef.current && albumUrl === autoFilledAlbumRef.current) {
      setAlbumUrl("");
      autoFilledAlbumRef.current = null;
    }
  };

  const handleStartPhotosImport = async () => {
    if (!token || !selectedEventId || !albumUrl.trim()) return;
    setImporting(true);
    try {
      const job = await adminApi.startGooglePhotosImport(token, {
        event_id: selectedEventId,
        album_url: albumUrl.trim(),
      });
      setActiveJob(job);
      showToast(
        "Google Photos album import started. Photos will appear as they are indexed.",
        "success"
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Could not start Google Photos import.",
        "error"
      );
    } finally {
      setImporting(false);
    }
  };

  const handleConnect = async () => {
    if (!token) return;
    try {
      const { authorization_url } = await adminApi.getDriveAuthUrl(token);
      window.location.href = authorization_url;
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : "Google Drive OAuth is not configured yet.",
        "error"
      );
    }
  };

  const handleStartDriveImport = async () => {
    if (!token || !selectedEventId || !folderId.trim()) return;
    setImporting(true);
    try {
      const job = await adminApi.startDriveImport(token, {
        event_id: selectedEventId,
        drive_folder_id: folderId.trim(),
      });
      showToast(
        `Drive import job queued (${job.job_id.slice(0, 8)}).`,
        "success"
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Could not start Drive import.",
        "error"
      );
    } finally {
      setImporting(false);
    }
  };

  const jobTotal = activeJob?.total_files ?? 0;
  const jobDone = activeJob
    ? activeJob.imported_files +
      activeJob.skipped_duplicates +
      activeJob.invalid_files +
      activeJob.failed_files
    : 0;
  const jobPercent =
    jobTotal > 0 ? Math.min(100, Math.round((jobDone / jobTotal) * 100)) : 0;

  const jobBadgeVariant = (status: DriveImportJob["status"]) => {
    if (status === "completed") return "success" as const;
    if (status === "failed" || status === "cancelled") return "danger" as const;
    if (status === "partial") return "warning" as const;
    return "brand" as const;
  };

  const selectedEvent = events.find((ev) => ev.id === selectedEventId) ?? null;

  return (
    <AdminShell
      title="Import Event Photos"
      subtitle="Import photos from a public Google Photos shared album (or Google Drive) and index faces for selfie search."
    >
      <div className="mb-6 inline-flex rounded-xl border border-zinc-200 bg-white p-1">
        <button
          type="button"
          onClick={() => setTab("photos")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            tab === "photos"
              ? "bg-indigo-50 text-indigo-700"
              : "text-zinc-600 hover:text-zinc-900"
          }`}
        >
          <Images className="h-4 w-4" />
          Google Photos Album
        </button>
        <button
          type="button"
          onClick={() => setTab("drive")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            tab === "drive"
              ? "bg-indigo-50 text-indigo-700"
              : "text-zinc-600 hover:text-zinc-900"
          }`}
        >
          <HardDriveDownload className="h-4 w-4" />
          Google Drive
        </button>
      </div>

      {tab === "photos" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="p-6 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <Images className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-base font-semibold text-zinc-900">
                    Google Photos Shared Album
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Public share link — no Google login or OAuth required
                  </p>
                </div>
              </div>
              <Badge variant={photosStatus?.configured ? "success" : "warning"}>
                {loading
                  ? "Checking..."
                  : photosStatus?.configured
                    ? "Ready"
                    : "Not Configured"}
              </Badge>
            </div>

            {photosStatus?.message && (
              <div className="mt-5 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <p className="text-xs leading-relaxed">{photosStatus.message}</p>
              </div>
            )}

            <div className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="photos-event-select"
                  className="block text-sm font-medium text-zinc-700"
                >
                  Target Event
                </label>
                <select
                  id="photos-event-select"
                  value={selectedEventId}
                  onChange={(e) => handleEventChange(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                >
                  {events.length === 0 ? (
                    <option value="">Create an event first</option>
                  ) : (
                    events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.event_name} ({ev.photo_count} photos)
                      </option>
                    ))
                  )}
                </select>
                {selectedEvent && (
                  <p className="mt-1.5 text-xs text-zinc-500">
                    Currently {selectedEvent.photo_count} photos,{" "}
                    {selectedEvent.processed_count} processed, {selectedEvent.face_count}{" "}
                    faces indexed.
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="album-url"
                  className="block text-sm font-medium text-zinc-700"
                >
                  Google Photos Shared Album Link
                </label>
                <div className="mt-1.5 flex flex-col gap-3 sm:flex-row">
                  <input
                    id="album-url"
                    type="url"
                    value={albumUrl}
                    onChange={(e) => setAlbumUrl(e.target.value)}
                    placeholder="https://photos.app.goo.gl/..."
                    className="h-10 flex-1 rounded-xl border border-zinc-200 px-3.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                  />
                  <Button
                    loading={importing}
                    disabled={
                      !photosStatus?.configured ||
                      !albumUrl.trim() ||
                      !selectedEventId ||
                      (activeJob ? ACTIVE_JOB_STATUSES.has(activeJob.status) : false)
                    }
                    onClick={handleStartPhotosImport}
                  >
                    Start Import & Indexing
                  </Button>
                </div>
                <p className="mt-2 text-xs text-zinc-500">
                  In Google Photos open the album, tap Share → create link with
                  &quot;Anyone with the link&quot;, then paste it here. Photos are
                  downloaded at up to 2048px and processed privately. Video items in
                  the album are skipped (only photos are indexed).
                </p>
              </div>

              {activeJob && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-sm text-indigo-950">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-2 font-medium">
                      {ACTIVE_JOB_STATUSES.has(activeJob.status) ? (
                        <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                      ) : activeJob.status === "completed" ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : activeJob.status === "partial" ? (
                        <AlertTriangle className="h-4 w-4 text-amber-600" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-600" />
                      )}
                      Album Import: {activeJob.status.toUpperCase()}
                    </p>
                    <Badge variant={jobBadgeVariant(activeJob.status)}>
                      {jobDone}/{jobTotal || "?"} processed
                    </Badge>
                  </div>

                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-indigo-100">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        activeJob.status === "failed"
                          ? "bg-rose-500"
                          : activeJob.status === "partial"
                            ? "bg-amber-500"
                            : "bg-indigo-600"
                      }`}
                      style={{
                        width: `${
                          activeJob.status === "completed"
                            ? 100
                            : Math.max(jobPercent, ACTIVE_JOB_STATUSES.has(activeJob.status) ? 4 : 0)
                        }%`,
                      }}
                    />
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-indigo-900 sm:grid-cols-5">
                    <div className="rounded-lg bg-white/70 px-2.5 py-2">
                      <div className="text-indigo-500">Total photos</div>
                      <div className="text-sm font-semibold">{activeJob.total_files}</div>
                    </div>
                    <div className="rounded-lg bg-white/70 px-2.5 py-2">
                      <div className="text-indigo-500">Imported</div>
                      <div className="text-sm font-semibold">{activeJob.imported_files}</div>
                    </div>
                    <div className="rounded-lg bg-white/70 px-2.5 py-2">
                      <div className="text-indigo-500">Duplicates</div>
                      <div className="text-sm font-semibold">
                        {activeJob.skipped_duplicates}
                      </div>
                    </div>
                    <div className="rounded-lg bg-white/70 px-2.5 py-2">
                      <div className="text-indigo-500">Invalid</div>
                      <div className="text-sm font-semibold">{activeJob.invalid_files}</div>
                    </div>
                    <div className="rounded-lg bg-white/70 px-2.5 py-2">
                      <div className="text-indigo-500">Failed</div>
                      <div className="text-sm font-semibold">{activeJob.failed_files}</div>
                    </div>
                  </div>

                  {activeJob.last_error && (
                    <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                      {activeJob.last_error}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-indigo-700">
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Clock className="h-3.5 w-3.5" />
                      Job {activeJob.job_id.slice(0, 8)}
                    </span>
                    {ACTIVE_JOB_STATUSES.has(activeJob.status) && (
                      <span className="text-indigo-500">
                        Indexing runs in the background — this panel refreshes every 2s.
                        You can leave this page; the import continues on the server.
                      </span>
                    )}
                  </div>

                  {!ACTIVE_JOB_STATUSES.has(activeJob.status) && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Link href="/events">
                        <Button size="sm" variant="secondary">
                          <QrCode className="h-3.5 w-3.5" />
                          Get Shareable QR Code
                        </Button>
                      </Link>
                      <Link href="/events">
                        <Button size="sm" variant="ghost">
                          <ExternalLink className="h-3.5 w-3.5" />
                          View Events
                        </Button>
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </div>
          </Card>

          <Card className="p-6">
            <div className="flex items-center gap-2 text-indigo-600">
              <ShieldCheck className="h-5 w-5" />
              <h2 className="text-base font-semibold text-zinc-900">
                Google Photos Pipeline
              </h2>
            </div>
            <ol className="mt-4 space-y-3 text-sm text-zinc-600">
              {photosWorkflowSteps.map((step, idx) => (
                <li key={idx} className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-zinc-300" />
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="p-6 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <HardDriveDownload className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-base font-semibold text-zinc-900">
                    Google Drive Connection
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Scope: https://www.googleapis.com/auth/drive.readonly
                  </p>
                </div>
              </div>
              <Badge variant={driveStatus?.connected ? "success" : "warning"}>
                {loading
                  ? "Checking..."
                  : driveStatus?.connected
                    ? "Connected"
                    : "Not Connected"}
              </Badge>
            </div>

            {driveStatus?.connected ? (
              <div className="mt-5 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <div>
                  <p className="font-medium">
                    Connected{driveStatus.google_email ? `: ${driveStatus.google_email}` : ""}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-emerald-800">
                    {driveStatus.message}
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <p className="font-medium">
                    Live Google OAuth credentials required
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-amber-800">
                    {driveStatus?.message ??
                      "This console never simulates a Drive connection. Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI, and TOKEN_ENCRYPTION_KEY in backend/.env."}
                  </p>
                </div>
              </div>
            )}

            <div className="mt-6 flex flex-wrap gap-3">
              <Button onClick={handleConnect} disabled={loading}>
                <FolderOpen className="h-4 w-4" />
                Connect Google Account
              </Button>
              <Button
                variant="secondary"
                disabled={!driveStatus?.connected}
                onClick={() =>
                  showToast("Connect a Drive account to sync folders.", "info")
                }
              >
                <RefreshCw className="h-4 w-4" />
                Refresh Folders
              </Button>
            </div>

            <div className="mt-8 space-y-4 border-t border-zinc-100 pt-6">
              <div>
                <label
                  htmlFor="drive-event-select"
                  className="block text-sm font-medium text-zinc-700"
                >
                  Target Event
                </label>
                <select
                  id="drive-event-select"
                  value={selectedEventId}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                >
                  {events.length === 0 ? (
                    <option value="">Create an event first</option>
                  ) : (
                    events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.event_name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label
                  htmlFor="folder-id"
                  className="block text-sm font-medium text-zinc-700"
                >
                  Authorized Google Drive Folder ID
                </label>
                <div className="mt-1.5 flex flex-col gap-3 sm:flex-row">
                  <input
                    id="folder-id"
                    type="text"
                    value={folderId}
                    onChange={(e) => setFolderId(e.target.value)}
                    placeholder="Paste Drive folder ID (e.g., 1A2b3C4d5E...)"
                    className="h-10 flex-1 rounded-xl border border-zinc-200 px-3.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                  />
                  <Button
                    loading={importing}
                    disabled={
                      !driveStatus?.connected || !folderId.trim() || !selectedEventId
                    }
                    onClick={handleStartDriveImport}
                  >
                    Start Import & Indexing
                  </Button>
                </div>
                <p className="mt-2 text-xs text-zinc-500">
                  Supported formats: JPG, JPEG, PNG, WEBP. Duplicate files are
                  skipped automatically using Drive file IDs and SHA-256 hashes.
                </p>
              </div>
            </div>
          </Card>

          <Card className="p-6">
            <div className="flex items-center gap-2 text-indigo-600">
              <ShieldCheck className="h-5 w-5" />
              <h2 className="text-base font-semibold text-zinc-900">
                Drive Pipeline
              </h2>
            </div>
            <ol className="mt-4 space-y-3 text-sm text-zinc-600">
              {driveWorkflowSteps.map((step, idx) => (
                <li key={idx} className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-zinc-300" />
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      )}
    </AdminShell>
  );
}
