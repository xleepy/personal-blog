import Image from "next/image";
import Win98WindowShell from "@/components/Win98WindowShell";
import { projects } from "./projects";

const title = "My Projects";

export const metadata = {
  title,
  description: "A portfolio of my personal projects.",
};

export default function ProjectsPage() {
  return (
    <Win98WindowShell
      windowId="page"
      title={title}
      label={title}
      className="win98-page-window"
      minWidth={320}
      minHeight={220}
      closeAction={{ href: "/" }}
    >
      <div className="win98-address-bar">
        <span>Address</span>
        <div className="win98-address-input">
          <span aria-hidden="true" className="win98-mini-folder" />
          C:\My Blog\My Projects
        </div>
      </div>

      <div className="win98-window-content">
        <h1 className="sr-only">{title}</h1>
        <ul role="list" className="grid gap-3">
          {projects.map(({ slug, title, category, description, technologies, links, screenshot }) => (
            <li key={slug}>
              <article
                id={slug}
                className="flex flex-wrap items-start gap-5 border border-[var(--win98-shadow)] bg-[#f7f7f7] p-4"
              >
                <div className="min-w-0 flex-[1_1_17rem]">
                  <p className="text-[var(--text-muted)]">{category}</p>
                  <h2 className="mt-1 text-2xl leading-tight font-bold">{title}</h2>
                  <p className="mt-3 text-sm leading-relaxed">{description}</p>
                  <p className="mt-3 text-[var(--text-muted)]">{technologies.join(" · ")}</p>

                  <div className="mt-5 flex flex-wrap gap-2">
                    {links.map(({ label, href }) => (
                      <a
                        key={href}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="win98-button inline-flex min-h-9 items-center px-3 font-bold"
                      >
                        {label}
                      </a>
                    ))}
                  </div>
                </div>

                {screenshot && (
                  <div
                    className="win98-inset-panel mx-auto min-w-0 max-w-[19rem] flex-[1_1_16rem] p-1"
                  >
                    <Image
                      src={screenshot.image}
                      alt={screenshot.alt}
                      className="block h-auto w-full"
                    />
                  </div>
                )}
              </article>
            </li>
          ))}
        </ul>
      </div>
    </Win98WindowShell>
  );
}
