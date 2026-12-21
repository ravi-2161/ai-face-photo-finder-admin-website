import Link from "next/link";
import { ShieldCheck } from "lucide-react";

export function BrandLogo({ href = "/dashboard" }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2.5 group">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm shadow-indigo-600/25 transition-transform duration-150 group-hover:scale-105">
        <ShieldCheck className="h-5 w-5" />
      </span>
      <span className="text-base font-semibold tracking-tight text-zinc-900">
        FaceFinder <span className="text-indigo-600">Admin</span>
      </span>
    </Link>
  );
}
