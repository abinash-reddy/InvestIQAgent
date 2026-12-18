import type { Metadata } from "next";
import { Analysis } from "@/components/app/analysis";

export const metadata: Metadata = { title: "Financial analysis" };

export default function Page() {
  return <Analysis />;
}
