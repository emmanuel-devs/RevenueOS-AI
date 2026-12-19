import { DashboardShell } from "@/components/dashboard-shell";
import { requireWorkspace } from "@/lib/auth/workspace";

export default async function Home() {
  const workspace = await requireWorkspace();
  return (
    <DashboardShell
      workspaceName={workspace.organizationName}
      userEmail={workspace.email}
      role={workspace.role}
    />
  );
}
