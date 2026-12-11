export const postsHref = "/posts";

export const desktopAppTitles = {
  "recent-posts": "Recent Posts",
  minesweeper: "Minesweeper",
  paint: "Paint",
};

export const desktopPageShortcuts = [
  {
    href: postsHref,
    title: desktopAppTitles["recent-posts"],
    icon: "folder",
    description: "Browse the latest blog entries",
  },
  {
    href: "/projects",
    title: "My Projects",
    icon: "folder",
    description: "Browse my project portfolio",
  },
  {
    href: "/about",
    title: "About Me",
    icon: "computer",
    description: "Open author information",
  },
] as const;
