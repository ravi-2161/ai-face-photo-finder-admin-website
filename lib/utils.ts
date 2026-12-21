export function cn(...classes: Array<string | undefined | null | false>): string {
  return classes.filter(Boolean).join(" ");
}

export function formatDate(value?: string | null): string {
  if (!value) return "Date TBA";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export const USER_WEBSITE_URL = (
  process.env.NEXT_PUBLIC_USER_WEBSITE_URL ?? "http://localhost:3000"
).replace(/\/$/, "");
