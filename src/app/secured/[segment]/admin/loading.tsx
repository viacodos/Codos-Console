import { EnterpriseLoadingScreen } from "@/components/EnterpriseLoadingScreen";

export default function AdminLoading() {
  return (
    <EnterpriseLoadingScreen
      title="Loading Via Codos Operations"
      subtitle="Verifying your administrator session and MFA status…"
      badge="MFA-protected session · Via Codos Operations"
    />
  );
}
