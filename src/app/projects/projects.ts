import type { StaticImageData } from "next/image";
import booChatScreenshot from "./boo-chat-extension.png";

type Project = {
  slug: string;
  title: string;
  category: string;
  description: string;
  technologies: readonly string[];
  links: readonly { label: string; href: string }[];
  screenshot?: { image: StaticImageData; alt: string };
};

export const projects: readonly Project[] = [
  {
    slug: "boo-chat-extension",
    title: "Boo Chat Extension",
    category: "Chrome extension for Twitch",
    description:
      "Find emotes from 7TV, BetterTTV, and Twitch in one picker, preview images from chat links, and filter or highlight messages.",
    technologies: ["TypeScript", "React"],
    links: [
      {
        label: "Install for Chrome",
        href: "https://chromewebstore.google.com/detail/pdddccnhenmnlhmaimchdkepiphmlcoi",
      },
      {
        label: "View on GitHub",
        href: "https://github.com/xleepy/boo-chat-extension",
      },
    ],
    screenshot: {
      image: booChatScreenshot,
      alt: "Boo's Twitch chat emote picker showing recent and global 7TV emotes",
    },
  },
];
