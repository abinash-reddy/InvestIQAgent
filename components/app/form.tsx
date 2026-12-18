import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import { useId } from "react";

export function Field({ label, hint, children, className, optional }: { label: string; hint?: React.ReactNode; optional?: boolean; className?: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-[13px] font-medium text-foreground">
        {label}
        {optional && <span className="ml-1.5 font-normal text-muted-foreground">optional</span>}
      </label>
      {children(id)}
      {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function NativeSelect({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <div className="relative">
      <select
        {...props}
        className={cn(
          "h-9 w-full appearance-none rounded-lg border border-input bg-card pl-3 pr-8 text-sm text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-50 dark:bg-input/30",
          className,
        )}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
    </div>
  );
}

/** A small set of mutually exclusive choices, shown as a segmented control. */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; hint?: string }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "rounded-lg border px-3 py-2 text-left transition-colors",
              on ? "border-primary bg-accent text-accent-foreground" : "border-input bg-card text-foreground hover:bg-muted dark:bg-input/30",
            )}
          >
            <span className="block text-sm font-medium">{o.label}</span>
            {o.hint && <span className={cn("mt-0.5 block text-xs", on ? "text-accent-foreground/80" : "text-muted-foreground")}>{o.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}

export const inputClass = "h-9 bg-card dark:bg-input/30";
