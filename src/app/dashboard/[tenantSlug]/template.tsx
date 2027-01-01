import type { ReactNode } from "react";

export default function DashboardTemplate({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="dashboard-page-enter">{children}</div>;
}
