import type { Metadata } from "next";
import { NewResearch } from "@/components/research/new-research";

export const metadata: Metadata = { title: "New research" };

export default function Page() {
  return <NewResearch />;
}
