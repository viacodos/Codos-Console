import { Suspense, type ReactNode } from "react";
import { notFound } from "next/navigation";
import AdminShell from "./AdminShell";
import { AdminShellSkeleton } from "./AdminSkeletons";

type Props = { children: ReactNode; params: Promise<{ segment: string }> };

async function SecuredLayout({ params, children }: Props) {
  const { segment } = await params;
  if (segment !== (process.env.ADMIN_URL_SEGMENT || "zxcvbnm123")) notFound();
  return <AdminShell root={`/secured/${segment}/admin`}>{children}</AdminShell>;
}

export default function Layout(props: Props) {
  return (
    <Suspense
      fallback={
        <AdminShellSkeleton includeHeader label="Loading administration…" />
      }
    >
      <SecuredLayout {...props} />
    </Suspense>
  );
}
