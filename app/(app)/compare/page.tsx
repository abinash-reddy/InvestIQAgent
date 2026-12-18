import type { Metadata } from "next";
import { Compare } from "@/components/app/compare";

export const metadata: Metadata = { title: "Compare companies" };

export default function Page() {
  return <Compare />;
}
