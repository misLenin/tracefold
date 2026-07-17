import type { ReactNode } from "react";
import { DemoSessionProvider } from "../../features/tracepilot/demo/DemoSessionProvider";

export default function ProjectsLayout({ children }: { children: ReactNode }) {
  return <DemoSessionProvider>{children}</DemoSessionProvider>;
}
