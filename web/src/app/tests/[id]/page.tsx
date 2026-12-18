"use client";

import { useParams } from "next/navigation";
import TestForm from "@/components/TestForm";

export default function EditTestPage() {
  const { id } = useParams() as { id: string };
  return <TestForm testId={id} />;
}
