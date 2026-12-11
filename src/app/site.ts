import type { Metadata } from "next";
import { authorAvatar } from "@/_pages/desktop";

const origin = "https://xleepy.github.io";
export const siteTitle = "My Blog 98";

export function siteUrl(path: string) {
  return `${origin}${process.env.BASE_PATH ?? ""}${path}`;
}

export function pageMetadata({ path, title, description, type = "website" }: {
  path: string;
  title: string;
  description: string;
  type?: "website" | "article";
}): Metadata {
  const url = siteUrl(path);
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type,
      url,
      title,
      description,
      siteName: siteTitle,
      images: [{
        url: new URL(authorAvatar.src, origin),
        width: authorAvatar.width,
        height: authorAvatar.height,
        alt: "Author avatar",
      }],
    },
  };
}
