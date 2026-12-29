import { CircleCheck, TriangleAlert, CircleX, OctagonAlert, type LucideIcon } from "lucide-react";

export type Status = "PASS" | "WARN" | "FAIL" | "ERROR";

export const STATUS: Record<Status, { label: string; icon: LucideIcon; text: string; soft: string; chart: string }> = {
  PASS: { label: "Pass", icon: CircleCheck, text: "text-good", soft: "bg-good-soft text-good", chart: "#0aac23" },
  WARN: { label: "Warning", icon: TriangleAlert, text: "text-warn", soft: "bg-warn-soft text-warn", chart: "#fbb315" },
  FAIL: { label: "Fail", icon: CircleX, text: "text-bad", soft: "bg-bad-soft text-bad", chart: "#dc3c3d" },
  ERROR: { label: "Error", icon: OctagonAlert, text: "text-bad", soft: "bg-bad-soft text-bad", chart: "#dc3c3d" },
};

export function StatusBadge({ status, size = "md", label }: { status: Status; size?: "sm" | "md"; label?: string }) {
  const s = STATUS[status];
  const Icon = s.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full font-medium whitespace-nowrap ${s.soft} ${size === "sm" ? "py-0.5 pr-2 pl-1.5 text-[11.5px]" : "py-1 pr-2.5 pl-2 text-xs"}`}>
      <Icon className={size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4"} strokeWidth={2.25} />
      {label ?? s.label}
    </span>
  );
}

export function StatusIcon({ status, className = "h-5 w-5" }: { status: Status; className?: string }) {
  const s = STATUS[status];
  const Icon = s.icon;
  return <Icon className={`${className} ${s.text}`} strokeWidth={2} aria-label={s.label} />;
}
