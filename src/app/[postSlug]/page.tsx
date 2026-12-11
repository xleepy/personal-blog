import { notFound } from "next/navigation";
import { getPostSlugs, getPostMetadata, PostWindow } from "@/_pages/desktop";
import { pageMetadata } from "../site";

type Props = { params: Promise<{ postSlug: string }> };

export const dynamicParams = false;

export async function generateStaticParams() {
  return (await getPostSlugs()).map((postSlug) => ({ postSlug }));
}

async function getPost(params: Props["params"]) {
  const { postSlug } = await params;
  const postSlugs = await getPostSlugs();

  if (!postSlugs.includes(postSlug)) {
    notFound();
  }

  return { slug: postSlug, ...await getPostMetadata(postSlug) };
}

export async function generateMetadata({ params }: Props) {
  const { slug, title, description } = await getPost(params);
  return pageMetadata({ path: `/${slug}`, title, description, type: "article" });
}

export default async function Page({ params }: Props) {
  const { slug, title } = await getPost(params);
  return <PostWindow slug={slug} title={title} />;
}
