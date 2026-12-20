import { DashboardShell } from "@/components/dashboard-shell";
import { requireWorkspace } from "@/lib/auth/workspace";

export default async function Home() {
  const workspace = await requireWorkspace();
  const now = new Date();
  const dateOptions: Intl.DateTimeFormatOptions = {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Lagos",
  };
  const monthOptions: Intl.DateTimeFormatOptions = {
    month: "short",
    year: "numeric",
    timeZone: "Africa/Lagos",
  };

  return (
    <DashboardShell
      workspaceName={workspace.organizationName}
      userEmail={workspace.email}
      role={workspace.role}
      todayLabel={new Intl.DateTimeFormat("en-GB", dateOptions).format(now)}
      monthLabel={new Intl.DateTimeFormat("en-US", monthOptions).format(now)}
    />
  );
}
