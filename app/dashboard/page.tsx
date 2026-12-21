"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  Image as ImageIcon,
  ScanFace,
  Search,
  Download,
  Plus,
  HardDriveDownload,
  Activity,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { adminApi } from "@/services/api";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import type { DashboardStats, HealthStatus } from "@/types";
import { formatDate } from "@/lib/utils";

export default function AdminDashboardPage() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const h = await adminApi.health();
        if (active) setHealth(h);
      } catch {
        if (active) {
          setNotice("Shared backend API is unreachable. Start FastAPI on port 8000.");
        }
      }

      const supabase = getSupabaseBrowserClient();
      const token = supabase
        ? (await supabase.auth.getSession()).data.session?.access_token
        : null;
      if (!token) {
        if (active) setLoading(false);
        return;
      }

      try {
        const s = await adminApi.getDashboardStats(token);
        if (active) setStats(s);
      } catch (err) {
        if (active) {
          setNotice(err instanceof Error ? err.message : "Could not load dashboard stats.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const statCards = [
    { label: "Total Events", value: stats?.total_events ?? "—", icon: CalendarDays },
    { label: "Imported Photos", value: stats?.total_photos ?? "—", icon: ImageIcon },
    { label: "Detected Faces", value: stats?.total_detected_faces ?? "—", icon: ScanFace },
    { label: "Visitor Searches", value: stats?.total_searches ?? "—", icon: Search },
    { label: "Total Downloads", value: stats?.total_downloads ?? "—", icon: Download },
  ];

  return (
    <AdminShell
      title="Dashboard"
      subtitle="Monitor events, imported photo libraries, face indexing, and visitor activity."
      action={
        <div className="flex flex-wrap gap-2.5">
          <Link href="/import">
            <Button variant="secondary" size="sm">
              <HardDriveDownload className="h-4 w-4" />
              Import from Drive
            </Button>
          </Link>
          <Link href="/events">
            <Button size="sm">
              <Plus className="h-4 w-4" />
              Manage Events
            </Button>
          </Link>
        </div>
      }
    >
      {notice && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <p>{notice}</p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {statCards.map((item) => {
          const Icon = item.icon;
          return (
            <Card key={item.label} className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-500">
                  {item.label}
                </span>
                <Icon className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-3 text-2xl font-semibold tracking-tight text-zinc-900">
                {loading ? "..." : item.value}
              </p>
            </Card>
          );
        })}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="p-6 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-zinc-900">Recent Events</h2>
            <Link
              href="/events"
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              View all
            </Link>
          </div>
          {stats && stats.recent_events.length > 0 ? (
            <div className="mt-4 divide-y divide-zinc-100">
              {stats.recent_events.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between py-3">
                  <div>
                    <p className="text-sm font-medium text-zinc-900">
                      {ev.event_name}
                    </p>
                    <p className="text-xs text-zinc-500">{formatDate(ev.event_date)}</p>
                  </div>
                  <Badge variant={ev.is_public ? "success" : "neutral"}>
                    {ev.is_public ? "Active" : "Inactive"}
                  </Badge>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-6 rounded-xl border border-dashed border-zinc-200 py-10 text-center">
              <CalendarDays className="mx-auto h-7 w-7 text-zinc-300" />
              <p className="mt-2 text-sm font-medium text-zinc-700">
                No events yet
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Create an event to generate a public link for visitors.
              </p>
            </div>
          )}
        </Card>

        <Card className="p-6">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-zinc-900">
              System Readiness
            </h2>
          </div>
          <div className="mt-4 space-y-3 text-sm">
            {[
              { label: "Shared FastAPI Backend", ready: Boolean(health) },
              { label: "Supabase DB & Auth", ready: Boolean(health?.supabase_configured) },
              { label: "Google Drive OAuth", ready: Boolean(health?.google_drive_configured) },
              { label: "AI Face Model", ready: Boolean(health?.face_model_configured) },
            ].map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between rounded-xl border border-zinc-100 bg-zinc-50 px-3.5 py-2.5"
              >
                <span className="text-zinc-700">{row.label}</span>
                {row.ready ? (
                  <Badge variant="success">
                    <CheckCircle2 className="h-3 w-3" />
                    Ready
                  </Badge>
                ) : (
                  <Badge variant="warning">Pending</Badge>
                )}
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs leading-relaxed text-zinc-500">
            Processing queue:{" "}
            <strong className="text-zinc-700">
              {stats?.processing_queue_count ?? 0}
            </strong>{" "}
            photos awaiting indexing.
          </p>
        </Card>
      </div>
    </AdminShell>
  );
}
