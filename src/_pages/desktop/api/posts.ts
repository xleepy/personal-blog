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

export const getPostMetadata = cache(async (slug: string) => {
  const file = `${postsDirectory}/${slug}.mdx`;
  const { data: { title, description } } = matter(await readFile(file, "utf8"));

  if (typeof title !== "string" || !title.trim()) {
    throw new Error(`Missing post title in ${file}`);
  }

  if (description !== undefined && (typeof description !== "string" || !description.trim())) {
    throw new Error(`Invalid post description in ${file}`);
  }

  return { title, description: description ?? title };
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
    const { title } = await getPostMetadata(slug);
    posts.push({
      path: slug,
      title,
      modifiedAt: await modifiedAt(`${postsDirectory}/${slug}.mdx`),
    });
  }

  return posts;
}
