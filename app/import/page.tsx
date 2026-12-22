"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Photo importing now happens only through the Create Event flow on the
 * Events page, so this old page simply redirects there.
 */
export default function ImportRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/events");
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f6f7fb] text-sm text-zinc-500">
      Importing is part of creating an event now - opening Events...
    </div>
  );
}
