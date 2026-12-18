"use client";

import { FileQuestion } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect } from "react";
import { EmptyState, Shimmer } from "@/components/app/bits";
import { buttonVariants } from "@/components/ui/button";
import { useRecord } from "@/lib/storage/hooks";
import { ReportView } from "./report-view";

/** Reports live in this browser's storage, so the page loads them on the client by id. */
export function ReportLoader() {
  const { id } = useParams<{ id: string }>();
  const { item, loading } = useRecord("research", id);

  useEffect(() => {
    if (item) document.title = `${item.report.company.name} research report | InvestIQ AI`;
  }, [item]);

  if (loading) {
    return (
      <div className="space-y-5" aria-busy="true" aria-label="Loading report">
        <Shimmer className="h-5 w-48" />
        <Shimmer className="h-12 w-96 max-w-full" />
        <Shimmer className="h-16" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Shimmer key={i} className="h-36" />
          ))}
        </div>
        <Shimmer className="h-80" />
      </div>
    );
  }
  if (!item) {
    return (
      <EmptyState
        icon={FileQuestion}
        title="This report is not in this browser"
        action={
          <Link href="/research/new" className={buttonVariants()}>
            Start new research
          </Link>
        }
      >
        Reports are saved locally in the browser that created them. It may have been deleted, or created in a different browser or profile.
      </EmptyState>
    );
  }
  return <ReportView key={item.id} saved={item} />;
}
