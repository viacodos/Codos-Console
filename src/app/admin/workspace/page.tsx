"use client";

import { useRouter } from "next/navigation";
import { UserWorkspaceDashboard } from "@/components/UserWorkspaceDashboard";

export default function AdminWorkspacePage() {
  const router = useRouter();
  return <UserWorkspaceDashboard heading="Admin Profile & Workspace" launch={tab => router.push(`/console#${tab}`)} />;
}
