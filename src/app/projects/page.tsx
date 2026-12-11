import { ProjectsWindow, projectsTitle } from "@/_pages/desktop";
import { pageMetadata } from "../site";

export const metadata = pageMetadata({
  path: "/projects",
  title: projectsTitle,
  description: "A portfolio of my personal projects.",
});

export default function ProjectsPage() {
  return <ProjectsWindow />;
}
