import { Suspense, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { EnterpriseLoadingScreen } from "@/components/EnterpriseLoadingScreen";
import AdminShell from "./AdminShell";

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
        <EnterpriseLoadingScreen
          title="Loading Via Codos Operations"
          subtitle="Verifying your administrator session and MFA status…"
          badge="MFA-protected session · Via Codos Operations"
        />
      }
    >
      <SecuredLayout {...props} />
    </Suspense>
  );
}
