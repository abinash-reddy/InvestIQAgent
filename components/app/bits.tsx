import { cn } from "cn";
import { AlertTriangle, ExternalLink, Info, Loader2, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { DISCLAIMER_TEXT } from "@/lib/constants";
import type { DataPoint, MetricKind, SourceRef } from "@/lib/data/types";
import { STATUS_LABEL, formatDate, formatPoint } from "@/lib/format";

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={cn("size-7", className)} aria-hidden="true">
      <rect width="28" height="28" rx="7" fill="var(--primary)" />
      <path d="M6.5 19.5 11 14l3.6 3 6.9-8.5" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="21.5" cy="8.5" r="2.1" fill="#fff" />
    </svg>
  );
}

export function Wordmark({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn("flex items-center gap-2.5 rounded-md text-[15px] font-semibold tracking-tight text-ink", className)}>
      <Logo />
      <span>
        InvestIQ <span className="font-normal text-muted-foreground">AI</span>
      </span>
    </Link>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-[1.75rem] leading-tight text-ink sm:text-[2rem]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, children, action }: { icon: React.ComponentType<{ className?: string }>; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-border px-6 py-12 text-center">
      <div className="mb-3 grid size-10 place-items-center rounded-full bg-accent text-accent-foreground">
        <Icon className="size-5" />
      </div>
      <h3 className="text-[15px] font-medium text-ink">{title}</h3>
      {children && <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "info", title, children, className }: { tone?: "info" | "warn" | "error"; title?: string; children: React.ReactNode; className?: string }) {
  const Icon = tone === "info" ? Info : tone === "warn" ? AlertTriangle : ShieldAlert;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex gap-3 rounded-lg border px-3.5 py-3 text-sm leading-relaxed",
        tone === "info" && "border-border bg-muted/50 text-muted-foreground",
        tone === "warn" && "border-caution/30 bg-caution/8 text-foreground",
        tone === "error" && "border-destructive/30 bg-destructive/8 text-foreground",
        className,
      )}
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", tone === "warn" && "text-caution", tone === "error" && "text-destructive")} />
      <div className="min-w-0">
        {title && <p className="font-medium text-ink">{title}</p>}
        <div className={cn(title && "mt-0.5")}>{children}</div>
      </div>
    </div>
  );
}

export function Disclaimer({ className }: { className?: string }) {
  return (
    <p className={cn("text-xs leading-relaxed text-muted-foreground", className)}>
      <span className="font-medium text-foreground">Research disclaimer.</span> {DISCLAIMER_TEXT}
    </p>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("size-4 animate-spin", className)} aria-hidden="true" />;
}

export function Shimmer({ className }: { className?: string }) {
  return <div className={cn("skeleton-shimmer rounded-md", className)} aria-hidden="true" />;
}

const STATUS_TONE: Record<DataPoint["status"], string> = {
  reported: "bg-fact/12 text-fact",
  derived: "bg-accent text-accent-foreground",
  manual: "bg-caution/12 text-caution",
  delayed: "bg-caution/12 text-caution",
  unavailable: "bg-muted text-muted-foreground",
};

export function StatusTag({ status, className }: { status: DataPoint["status"]; className?: string }) {
  return <span className={cn("inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium leading-none", STATUS_TONE[status], className)}>{STATUS_LABEL[status]}</span>;
}

/** The provenance line shown under every important number. */
export function Provenance({ dp, source, className }: { dp: DataPoint; source?: SourceRef; className?: string }) {
  if (dp.value === null) return <p className={cn("text-xs leading-snug text-muted-foreground", className)}>{dp.note || "No source provides this value."}</p>;
  const origin = dp.status === "reported" ? `SEC Form ${dp.form}${dp.filed ? `, filed ${formatDate(dp.filed)}` : ""}` : dp.status === "manual" ? "Entered manually" : dp.status === "derived" ? "Calculated" : (source?.name ?? "");
  return (
    <div className={cn("space-y-0.5 text-xs leading-snug text-muted-foreground", className)}>
      <p>
        {dp.fiscalLabel ? `${dp.fiscalLabel}, ` : ""}
        {dp.periodEnd ? `period ended ${formatDate(dp.periodEnd)}` : ""}
      </p>
      <p>
        {dp.filingUrl ? (
          <a href={dp.filingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline decoration-border underline-offset-2 hover:text-foreground">
            {origin}
            <ExternalLink className="size-3" />
          </a>
        ) : (
          origin
        )}
        {dp.formula ? `: ${dp.formula}` : ""}
      </p>
      {source && <p>Retrieved {formatDate(source.retrievedAt)}</p>}
    </div>
  );
}

export function MetricCard({ label, dp, kind, source, delta, className }: { label: string; dp: DataPoint; kind: MetricKind; source?: SourceRef; delta?: { value: number | null; label: string }; className?: string }) {
  const missing = dp.value === null;
  return (
    <div className={cn("panel flex flex-col p-4", className)}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] text-muted-foreground">
          {label}
          {!missing && kind === "money" && <span className="ml-1.5 text-[11px] text-muted-foreground/80">{dp.unit}</span>}
        </p>
        <StatusTag status={dp.status} />
      </div>
      <p className={cn("nums mt-2 font-display leading-none", missing ? "text-xl text-muted-foreground" : "text-[1.9rem] text-ink")}>{formatPoint(dp, kind)}</p>
      {delta && delta.value !== null && (
        <p className={cn("nums mt-1.5 text-xs font-medium", delta.value >= 0 ? "text-positive" : "text-negative")}>
          {delta.value >= 0 ? "▲" : "▼"} {Math.abs(delta.value * 100).toFixed(1)}% <span className="font-normal text-muted-foreground">{delta.label}</span>
        </p>
      )}
      <Provenance dp={dp} source={source} className="mt-3 border-t border-hairline pt-2.5" />
    </div>
  );
}
