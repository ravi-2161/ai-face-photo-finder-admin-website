"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  Plus,
  Copy,
  Trash2,
  Pencil,
  Globe,
  Lock,
  CalendarDays,
  AlertCircle,
  QrCode,
  Download,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Images,
  ScanFace,
} from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/hooks/useToast";
import { adminApi } from "@/services/api";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { formatDate, USER_WEBSITE_URL } from "@/lib/utils";
import type { DriveImportJob, EventFormPayload, EventItem } from "@/types";

const emptyForm: EventFormPayload = {
  event_name: "",
  description: "",
  cover_image: "",
  event_date: "",
  drive_folder_id: "",
  is_public: true,
};

export default function AdminEventsPage() {
  const { showToast } = useToast();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<EventFormPayload>(emptyForm);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<EventItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [qrEvent, setQrEvent] = useState<EventItem | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);

  // Latest import job per event, so each event card can show live progress.
  const [eventJobs, setEventJobs] = useState<Record<string, DriveImportJob>>({});

  const loadEventJobs = async (accessToken: string, list: EventItem[]) => {
    const entries = await Promise.all(
      list.map(async (ev) => {
        try {
          const jobs = await adminApi.listGooglePhotosJobs(accessToken, ev.id);
          return [ev.id, jobs[0] ?? null] as const;
        } catch {
          return [ev.id, null] as const;
        }
      })
    );
    const map: Record<string, DriveImportJob> = {};
    for (const [eventId, job] of entries) {
      if (job) map[eventId] = job;
    }
    setEventJobs(map);
  };

  const loadEvents = async (accessToken: string) => {
    try {
      const list = await adminApi.listEvents(accessToken);
      setEvents(list);
      setNotice(null);
      await loadEventJobs(accessToken, list);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to load events.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    async function init() {
      const supabase = getSupabaseBrowserClient();
      const accessToken = supabase
        ? (await supabase.auth.getSession()).data.session?.access_token ?? null
        : null;
      if (!accessToken) {
        if (active) setLoading(false);
        return;
      }
      if (active) {
        setToken(accessToken);
        await loadEvents(accessToken);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, []);

  // Poll active import jobs so the event cards update live.
  useEffect(() => {
    if (!token) return;
    const activeJobs = Object.values(eventJobs).filter(
      (job) => job.status === "queued" || job.status === "running"
    );
    if (activeJobs.length === 0) return;
    let stopped = false;
    const interval = window.setInterval(async () => {
      for (const job of activeJobs) {
        try {
          const updated = await adminApi.getGooglePhotosJob(token, job.job_id);
          if (stopped) return;
          setEventJobs((prev) => ({ ...prev, [updated.event_id]: updated }));
          if (updated.status === "completed") {
            showToast(
              `Import completed: ${updated.imported_files} photos and ${updated.faces_detected} faces indexed.`,
              "success"
            );
            await loadEvents(token);
          } else if (updated.status === "failed" || updated.status === "partial") {
            showToast(
              `Import ${updated.status}. ${updated.last_error ?? "Check the event card for details."}`,
              "error"
            );
          }
        } catch {
          // transient error: keep polling
        }
      }
    }, 2500);
    return () => {
      stopped = true;
      window.clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, eventJobs]);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setFormOpen(true);
  };

  const openEdit = (ev: EventItem) => {
    setEditingId(ev.id);
    setForm({
      event_name: ev.event_name,
      description: ev.description ?? "",
      cover_image: ev.cover_image ?? "",
      event_date: ev.event_date ?? "",
      drive_folder_id: ev.drive_folder_id ?? "",
      is_public: ev.is_public,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.event_name.trim()) {
      showToast("Event name is required.", "error");
      return;
    }
    if (!token) return;

    setSaving(true);
    try {
      const payload: EventFormPayload = {
        ...form,
        event_name: form.event_name.trim(),
        event_date: form.event_date || undefined,
        description: form.description || undefined,
        cover_image: form.cover_image || undefined,
        drive_folder_id: form.drive_folder_id || undefined,
      };
      if (editingId) {
        await adminApi.updateEvent(token, editingId, payload);
        showToast("Event updated.", "success");
        setFormOpen(false);
        await loadEvents(token);
      } else {
        const created = await adminApi.createEvent(token, payload);
        const source = (payload.drive_folder_id ?? "").trim();
        setFormOpen(false);
        if (source) {
          try {
            const isGooglePhotos =
              /photos\.app\.goo\.gl|photos\.google\.com\/share/i.test(source);
            const job = isGooglePhotos
              ? await adminApi.startGooglePhotosImport(token, {
                  event_id: created.id,
                  album_url: source,
                })
              : await adminApi.startDriveImport(token, {
                  event_id: created.id,
                  drive_folder_id: source,
                });
            setEventJobs((prev) => ({ ...prev, [created.id]: job }));
            showToast(
              "Event created - importing photos and indexing faces...",
              "success"
            );
          } catch (err) {
            showToast(
              `Event created, but the import could not start: ${
                err instanceof Error ? err.message : "unknown error"
              }`,
              "error"
            );
          }
        } else {
          showToast("Event created with secure public link.", "success");
        }
        await loadEvents(token);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save event.", "error");
    } finally {
      setSaving(false);
    }
  };

  const togglePublic = async (ev: EventItem) => {
    if (!token) return;
    try {
      await adminApi.updateEvent(token, ev.id, { is_public: !ev.is_public });
      showToast(
        !ev.is_public ? "Public event link activated." : "Public event link deactivated.",
        "success"
      );
      await loadEvents(token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Update failed.", "error");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !token) return;
    setDeleting(true);
    try {
      await adminApi.deleteEvent(token, deleteTarget.id);
      showToast("Event deleted.", "success");
      setDeleteTarget(null);
      await loadEvents(token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Delete failed.", "error");
    } finally {
      setDeleting(false);
    }
  };

  const copyPublicUrl = async (publicToken: string) => {
    const url = `${USER_WEBSITE_URL}/event/${publicToken}`;
    await navigator.clipboard.writeText(url);
    showToast("User website event link copied to clipboard.", "success");
  };

  const openQr = async (ev: EventItem) => {
    setQrEvent(ev);
    setQrDataUrl("");
    setQrError(null);
    setQrLoading(true);
    try {
      const url = `${USER_WEBSITE_URL}/event/${ev.public_token}`;
      const dataUrl = await QRCode.toDataURL(url, {
        width: 560,
        margin: 2,
        errorCorrectionLevel: "M",
        color: { dark: "#111827FF", light: "#FFFFFFFF" },
      });
      setQrDataUrl(dataUrl);
    } catch {
      setQrError("Could not generate the QR code. Copy the link instead.");
    } finally {
      setQrLoading(false);
    }
  };

  const closeQr = () => {
    setQrEvent(null);
    setQrDataUrl("");
    setQrError(null);
    setQrLoading(false);
  };

  const downloadQr = () => {
    if (!qrEvent || !qrDataUrl) return;
    const link = document.createElement("a");
    link.href = qrDataUrl;
    link.download = `qr-${qrEvent.event_name
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "event"}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast("QR code PNG downloaded.", "success");
  };

  const activeQrUrl = qrEvent ? `${USER_WEBSITE_URL}/event/${qrEvent.public_token}` : "";

  const jobStage = (
    job: DriveImportJob
  ): "PENDING" | "IMPORTING" | "INDEXING" | "COMPLETED" | "FAILED" => {
    if (job.status === "queued") return "PENDING";
    if (job.status === "running") {
      return job.imported_files > 0 ? "INDEXING" : "IMPORTING";
    }
    if (job.status === "completed") return "COMPLETED";
    return "FAILED";
  };

  const stageBadgeVariant = (stage: string) => {
    if (stage === "COMPLETED") return "success" as const;
    if (stage === "FAILED") return "danger" as const;
    if (stage === "PENDING") return "warning" as const;
    return "brand" as const;
  };

  const jobPercent = (job: DriveImportJob) => {
    if (job.status === "completed") return 100;
    if (!job.total_files) return 0;
    const done =
      job.imported_files +
      job.skipped_duplicates +
      job.invalid_files +
      job.failed_files;
    return Math.min(100, Math.round((done / job.total_files) * 100));
  };

  const isImportActive = (eventId: string) => {
    const job = eventJobs[eventId];
    return Boolean(job && (job.status === "queued" || job.status === "running"));
  };

  return (
    <AdminShell
      title="Events"
      subtitle={`Create events, configure Drive folders or Google Photos albums, and share links / QR codes pointing to ${USER_WEBSITE_URL}.`}
      action={
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          New Event
        </Button>
      }
    >
      {notice && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{notice}</p>
        </div>
      )}

      {loading ? (
        <Card className="p-10 text-center text-sm text-zinc-500">
          Loading events...
        </Card>
      ) : events.length === 0 ? (
        <Card className="p-12 text-center">
          <CalendarDays className="mx-auto h-8 w-8 text-zinc-300" />
          <h2 className="mt-3 text-base font-semibold text-zinc-900">
            No events yet
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-zinc-500">
            Create an event to generate a secure public link for the user
            website.
          </p>
          <Button className="mt-5" size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Create Event
          </Button>
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {events.map((ev) => (
            <Card key={ev.id} className="flex flex-col justify-between p-6">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold text-zinc-900">
                      {ev.event_name}
                    </h3>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      {formatDate(ev.event_date)} · Created{" "}
                      {new Date(ev.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  <Badge variant={ev.is_public ? "success" : "neutral"}>
                    {ev.is_public ? (
                      <>
                        <Globe className="h-3 w-3" /> Active
                      </>
                    ) : (
                      <>
                        <Lock className="h-3 w-3" /> Inactive
                      </>
                    )}
                  </Badge>
                </div>
                {ev.description && (
                  <p className="mt-3 text-sm text-zinc-600 line-clamp-2">
                    {ev.description}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap gap-3 text-xs text-zinc-500">
                  <span className="inline-flex items-center gap-1">
                    <Images className="h-3.5 w-3.5" /> Photos: {ev.photo_count}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <ScanFace className="h-3.5 w-3.5" /> Faces: {ev.face_count}
                  </span>
                  <span>Processed: {ev.processed_count}</span>
                </div>

                {eventJobs[ev.id] &&
                  (() => {
                    const job = eventJobs[ev.id];
                    const stage = jobStage(job);
                    const percent = jobPercent(job);
                    return (
                      <div className="mt-4 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                            Import status
                          </span>
                          <Badge variant={stageBadgeVariant(stage)}>{stage}</Badge>
                        </div>
                        <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-zinc-200">
                          <div
                            className={`h-2 rounded-full ${
                              stage === "FAILED"
                                ? "bg-rose-500"
                                : stage === "COMPLETED"
                                  ? "bg-emerald-500"
                                  : "bg-indigo-600"
                            }`}
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                        <p className="mt-1 text-right text-[11px] font-medium text-zinc-500">
                          {percent}%
                        </p>
                        <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px] text-zinc-600 sm:grid-cols-3">
                          {(
                            [
                              ["Total", job.total_files],
                              ["Imported", job.imported_files],
                              ["Duplicates", job.skipped_duplicates],
                              ["Invalid", job.invalid_files],
                              ["Failed", job.failed_files],
                              ["Faces", job.faces_detected],
                            ] as const
                          ).map(([label, value]) => (
                            <div
                              key={label}
                              className="rounded-lg bg-white px-2 py-1.5"
                            >
                              <span className="block text-zinc-400">{label}</span>
                              <span className="font-semibold text-zinc-800">
                                {value}
                              </span>
                            </div>
                          ))}
                        </div>
                        {job.last_error && stage === "FAILED" && (
                          <p className="mt-2 line-clamp-3 break-all text-[11px] text-rose-700">
                            {job.last_error}
                          </p>
                        )}
                      </div>
                    );
                  })()}
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-4">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => copyPublicUrl(ev.public_token)}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Link
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={isImportActive(ev.id)}
                  title={
                    isImportActive(ev.id)
                      ? "The QR code becomes available when importing and indexing finish."
                      : undefined
                  }
                  onClick={() => openQr(ev)}
                >
                  <QrCode className="h-3.5 w-3.5" />
                  QR Code
                </Button>
                <a
                  href={`${USER_WEBSITE_URL}/event/${ev.public_token}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Button variant="secondary" size="sm">
                    <ExternalLink className="h-3.5 w-3.5" />
                    View Event
                  </Button>
                </a>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => togglePublic(ev)}
                >
                  {ev.is_public ? "Deactivate" : "Activate"}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => openEdit(ev)}>
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  onClick={() => setDeleteTarget(ev)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? "Edit Event" : "Create Event"}
        description="Enter event details and paste a Google Drive or Google Photos link - the event is created and its photos are imported and face-indexed automatically."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-zinc-700">
              Event name *
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={form.event_name}
              onChange={(e) => setForm({ ...form, event_name: e.target.value })}
              placeholder="Annual Tech Summit 2026"
              className="mt-1 h-10 w-full rounded-xl border border-zinc-200 px-3.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-700">
              Description
            </label>
            <textarea
              rows={3}
              value={form.description ?? ""}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Short introduction shown to visitors on the user website."
              className="mt-1 w-full rounded-xl border border-zinc-200 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-zinc-700">
                Event date
              </label>
              <input
                type="date"
                value={form.event_date ?? ""}
                onChange={(e) => setForm({ ...form, event_date: e.target.value })}
                className="mt-1 h-10 w-full rounded-xl border border-zinc-200 px-3.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-zinc-700">
                Photo Source (Google Drive or Google Photos link)
              </label>
              <input
                type="text"
                value={form.drive_folder_id ?? ""}
                onChange={(e) =>
                  setForm({ ...form, drive_folder_id: e.target.value })
                }
                placeholder="https://photos.app.goo.gl/... or https://drive.google.com/drive/folders/..."
                className="mt-1 h-10 w-full rounded-xl border border-zinc-200 px-3.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-700">
              Cover image URL
            </label>
            <input
              type="url"
              value={form.cover_image ?? ""}
              onChange={(e) => setForm({ ...form, cover_image: e.target.value })}
              placeholder="https://..."
              className="mt-1 h-10 w-full rounded-xl border border-zinc-200 px-3.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <label className="flex items-center gap-2.5 text-sm text-zinc-700">
            <input
              type="checkbox"
              checked={form.is_public}
              onChange={(e) => setForm({ ...form, is_public: e.target.checked })}
              className="h-4 w-4 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
            />
            Activate public event link on user website
          </label>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setFormOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              {editingId
                ? "Save Changes"
                : form.drive_folder_id?.trim()
                  ? "Create Event & Import Photos"
                  : "Create Event"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(qrEvent)}
        onClose={closeQr}
        title="Shareable Event QR Code"
        description="Print or share this QR code — scanning it opens the user website directly on the selfie upload & face search page."
      >
        {qrEvent && (
          <div className="space-y-4">
            {qrEvent.is_public ? (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span>Event link is active — anyone scanning this QR can open the upload page.</span>
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  This event link is currently inactive. Activate the event so visitors
                  can open the QR link.
                </span>
              </div>
            )}

            <div className="flex flex-col items-center rounded-2xl border border-zinc-200 bg-white p-5">
              {qrLoading ? (
                <div className="flex h-56 w-56 items-center justify-center text-sm text-zinc-500">
                  Generating QR code...
                </div>
              ) : qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code to upload a selfie for ${qrEvent.event_name}`}
                  className="h-56 w-56"
                />
              ) : (
                <div className="flex h-56 w-56 items-center justify-center text-center text-sm text-rose-600">
                  {qrError ?? "QR code unavailable."}
                </div>
              )}
              <p className="mt-3 text-center text-sm font-semibold text-zinc-900">
                {qrEvent.event_name}
              </p>
              <p className="mt-0.5 text-center text-xs text-zinc-500">
                Scan to upload a selfie &amp; find matching photos
              </p>
            </div>

            <div className="rounded-xl bg-zinc-50 px-3.5 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                Shareable link
              </p>
              <p className="mt-1 break-all font-mono text-xs text-zinc-800">
                {activeQrUrl}
              </p>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => copyPublicUrl(qrEvent.public_token)}
              >
                <Copy className="h-3.5 w-3.5" />
                Copy Link
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!qrDataUrl}
                onClick={downloadQr}
              >
                <Download className="h-3.5 w-3.5" />
                Download PNG
              </Button>
              <a
                href={activeQrUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Button size="sm">
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open Upload Page
                </Button>
              </a>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Event?"
        description="This permanently deletes the event and cascades to all photos, face embeddings, search sessions, and logs."
      >
        <p className="text-sm text-zinc-700">
          Are you sure you want to delete{" "}
          <strong>{deleteTarget?.event_name}</strong>?
        </p>
        <div className="mt-6 flex justify-end gap-2.5">
          <Button
            variant="secondary"
            onClick={() => setDeleteTarget(null)}
            disabled={deleting}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={deleting}
            onClick={handleConfirmDelete}
          >
            Delete Permanently
          </Button>
        </div>
      </Modal>
    </AdminShell>
  );
}
