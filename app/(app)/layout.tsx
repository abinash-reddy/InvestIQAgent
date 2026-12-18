import { Suspense } from "react";
import { Shimmer } from "@/components/app/bits";
import { AppShell } from "@/components/app/shell";

function PageSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading page">
      <Shimmer className="h-9 w-64" />
      <Shimmer className="h-4 w-96 max-w-full" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Shimmer key={i} className="h-32" />
        ))}
      </div>
      <Shimmer className="h-72" />
    </div>
  );
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense fallback={<div className="p-8"><PageSkeleton /></div>}>
      <AppShell>
        <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
      </AppShell>
    </Suspense>
  );
}
