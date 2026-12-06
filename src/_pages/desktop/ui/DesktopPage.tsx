import type { ReactNode } from "react";
import { WeatherProvider } from "@/entities/weather";
import { City } from "@/widgets/city";
import { getBlogPostList } from "../api/posts";
import Desktop from "./Desktop";
import WeatherWidget from "./WeatherWidget";

export async function DesktopPage({ children }: { children: ReactNode }) {
  const posts = await getBlogPostList();
  const recentPosts = posts
    .sort((a, b) => b.modifiedAt.getTime() - a.modifiedAt.getTime())
    .map(({ title, path, modifiedAt }) => ({
      title,
      path,
      modifiedAt: modifiedAt.toISOString(),
    }));

  return (
    <WeatherProvider>
      <Desktop posts={recentPosts}>{children}</Desktop>
      <City />
      <WeatherWidget />
    </WeatherProvider>
  );
}
