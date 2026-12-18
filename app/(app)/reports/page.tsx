import type { Metadata } from "next";
import { Library } from "@/components/app/library";

export const metadata: Metadata = { title: "Reports" };

export default function Page() {
  return <Library mode="reports" />;
}
