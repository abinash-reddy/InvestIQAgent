import type { Metadata } from "next";
import { ReportLoader } from "@/components/report/report-loader";

export const metadata: Metadata = { title: "Research report" };

export default function Page() {
  return <ReportLoader />;
}
