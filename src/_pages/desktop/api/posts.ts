import { execFileSync } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { cache } from "react";
import matter from "gray-matter";

const postsDirectory = "src/markdown/posts";

export const getPostSlugs = cache(async () => {
  const files = await readdir(postsDirectory);

  return files
    .filter((file) => file.endsWith(".mdx"))
    .map((file) => file.slice(0, -4));
});

export const getPostTitle = cache(async (slug: string) => {
  const file = `${postsDirectory}/${slug}.mdx`;
  const { data: { title } } = matter(await readFile(file, "utf8"));

  if (typeof title !== "string" || !title.trim()) {
    throw new Error(`Missing post title in ${file}`);
  }

  return title;
});

async function modifiedAt(file: string) {
  let timestamp = "";
  try {
    timestamp = execFileSync("git", ["log", "-1", "--format=%aI", "--", file], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    // Static exports can run outside a Git checkout.
  }

  if (timestamp) {
    return new Date(timestamp);
  }

  return (await stat(file)).mtime;
}

export async function getBlogPostList() {
  const slugs = await getPostSlugs();
  const posts = [];

  for (const slug of slugs) {
    posts.push({
      path: slug,
      title: await getPostTitle(slug),
      modifiedAt: await modifiedAt(`${postsDirectory}/${slug}.mdx`),
    });
  }

  return posts;
}
