import type { MetadataRoute } from "next";
import { desktopPageShortcuts, getBlogPostList } from "@/_pages/desktop";
import { siteUrl } from "./site";

export const dynamic = "force-static";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const posts = await getBlogPostList();
  return [
    { url: siteUrl("/") },
    ...desktopPageShortcuts.map(({ href }) => ({ url: siteUrl(href) })),
    ...posts.map(({ path, modifiedAt }) => ({ url: siteUrl(`/${path}`), lastModified: modifiedAt })),
  ];
}
