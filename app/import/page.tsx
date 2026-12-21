"use client";

import React, { useEffect, useState } from "react";
import {
  HardDriveDownload,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  CheckCircle2,
  FolderOpen,
} from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { adminApi } from "@/services/api";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { useToast } from "@/hooks/useToast";
import type { DriveImportJob, DriveStatus, EventItem } from "@/types";

const workflowSteps = [
  "Connect Google account with least-privilege drive.readonly OAuth scope.",
  "Select an authorized Drive folder containing JPG, JPEG, PNG, or WEBP event photos.",
  "Retrieve paginated file metadata and skip duplicates (Drive file ID + SHA-256).",
  "Download batches securely into private Supabase Storage.",
  "Enqueue Celery background jobs for thumbnail generation & AI face embedding indexing.",
  "Monitor progress, handle failed downloads, and retry interrupted batches.",
];

export default function AdminImportPage() {
  const { showToast } = useToast();
  const [status, setStatus] = useState<DriveStatus | null>(null);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [selectedEventId, setSelectedEventId] = useState("");
  const [folderId, setFolderId] = useState("");
  const [activeJob, setActiveJob] = useState<DriveImportJob | null>(null);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const driveParam = params.get("drive");
    const reason = params.get("reason");
    if (driveParam === "connected") {
      showToast("Google Drive connected with read-only permissions.", "success");
      window.history.replaceState({}, "", window.location.pathname);
    } else if (driveParam === "error") {
      const errorMessages: Record<string, string> = {
        access_denied: "Google Drive authorization was cancelled.",
        invalid_state: "Security check failed (invalid or expired OAuth state). Please try again.",
        missing_refresh_token: "Google did not return a refresh token. Please reconnect and approve consent.",
        token_exchange_failed: "Google rejected the authorization code exchange.",
        not_configured: "Google Drive OAuth is not configured on the backend server.",
        database_unavailable: "Database is unavailable. Please check Supabase configuration.",
        storage_error: "Failed to save encrypted Drive connection.",
      };
      showToast(
        errorMessages[reason ?? ""] ?? "Google Drive connection failed. Please try again.",
        "error"
      );
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [showToast]);

  useEffect(() => {
    let active = true;
    async function load() {
      const supabase = getSupabaseBrowserClient();
      const token = supabase
        ? (await supabase.auth.getSession()).data.session?.access_token
        : null;
      if (!token) {
        if (active) setLoading(false);
        return;
      }
      try {
        const [driveRes, eventsRes] = await Promise.all([
          adminApi.getDriveStatus(token),
          adminApi.listEvents(token),
        ]);
        if (active) {
          setStatus(driveRes);
          setEvents(eventsRes);
          if (eventsRes.length > 0) setSelectedEventId(eventsRes[0].id);
        }
      } catch {
        // Keep null to display honest configuration notice
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const handleConnect = async () => {
    const supabase = getSupabaseBrowserClient();
    const token = supabase
      ? (await supabase.auth.getSession()).data.session?.access_token
      : null;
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

  const handleStartImport = async () => {
    if (!selectedEventId || !folderId.trim()) return;
    const supabase = getSupabaseBrowserClient();
    const token = supabase
      ? (await supabase.auth.getSession()).data.session?.access_token
      : null;
    if (!token) return;

    setImporting(true);
    try {
      const job = await adminApi.startDriveImport(token, {
        event_id: selectedEventId,
        drive_folder_id: folderId.trim(),
      });
      setActiveJob(job);
      showToast("Batch import job queued.", "success");
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Could not start Drive import.",
        "error"
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <AdminShell
      title="Google Drive Import"
      subtitle="Connect Google Drive with read-only permissions and import event photos for AI face indexing."
    >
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
            <Badge variant={status?.connected ? "success" : "warning"}>
              {loading
                ? "Checking..."
                : status?.connected
                ? "Connected"
                : "Not Connected"}
            </Badge>
          </div>

          {status?.connected ? (
            <div className="mt-5 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <div>
                <p className="font-medium">
                  Connected{status.google_email ? `: ${status.google_email}` : ""}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-emerald-800">
                  {status.message}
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
                  {status?.message ??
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
              disabled={!status?.connected}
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
                htmlFor="event-select"
                className="block text-sm font-medium text-zinc-700"
              >
                Target Event
              </label>
              <select
                id="event-select"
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
                  disabled={!status?.connected || !folderId.trim() || !selectedEventId}
                  onClick={handleStartImport}
                >
                  Start Import & Indexing
                </Button>
              </div>
              <p className="mt-2 text-xs text-zinc-500">
                Supported formats: JPG, JPEG, PNG, WEBP. Duplicate files are
                skipped automatically using Drive file IDs and SHA-256 hashes.
              </p>
            </div>

            {activeJob && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-900">
                <p className="font-medium">
                  Import Job Status: {activeJob.status.toUpperCase()}
                </p>
                <p className="mt-1 text-xs text-indigo-700">
                  Job ID: {activeJob.job_id} · Imported:{" "}
                  {activeJob.imported_files} · Duplicates skipped:{" "}
                  {activeJob.skipped_duplicates} · Failed:{" "}
                  {activeJob.failed_files}
                </p>
              </div>
            )}
          </div>
        </Card>

        <Card className="p-6">
          <div className="flex items-center gap-2 text-indigo-600">
            <ShieldCheck className="h-5 w-5" />
            <h2 className="text-base font-semibold text-zinc-900">
              Import Pipeline
            </h2>
          </div>
          <ol className="mt-4 space-y-3 text-sm text-zinc-600">
            {workflowSteps.map((step, idx) => (
              <li key={idx} className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-zinc-300" />
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </AdminShell>
  );
}
