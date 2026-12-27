import { Suspense } from "react";
import { groups } from "./navigation";
import { notFound } from "next/navigation";
import Operations from "./Operations";
import { AdminSectionSkeleton } from "../AdminSkeletons";

export const metadata = {
  title: "Via Codos | Operations",
  robots: { index: false, follow: false },
};

type RouteProps = { params: Promise<{ segment: string; section?: string[] }> };

export default function Page({ params }: RouteProps) {
  return (
    <Suspense fallback={<AdminSectionSkeleton />}>
      <AdminRoute params={params} />
    </Suspense>
  );
}

async function AdminRoute({ params }: RouteProps) {
  const { segment, section = [] } = await params;
  if (
    segment !== (process.env.ADMIN_URL_SEGMENT || "zxcvbnm123") ||
    section.length > 1 ||
    (section[0] &&
      section[0] !== "login" &&
      !groups.some((group) => Object.hasOwn(group.tabs, section[0])))
  ) {
    notFound();
  }
  return (
    <Operations
      key={section[0] || "overview"}
      root={`/secured/${segment}/admin`}
      section={section[0] || "overview"}
    />
  );
}
