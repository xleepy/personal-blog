import { notFound } from "next/navigation";
import Win98Window from "@/components/Win98Window";
import { getPostSlugs, getPostTitle } from "@/utilts/fileUtils";

type Props = { params: Promise<{ postSlug: string }> };

export const dynamicParams = false;

export async function generateStaticParams() {
  return (await getPostSlugs()).map((postSlug) => ({ postSlug }));
}

async function getPost(params: Props["params"]) {
  const { postSlug } = await params;
  if (!(await getPostSlugs()).includes(postSlug)) {
    notFound();
  }
  return { slug: postSlug, title: await getPostTitle(postSlug) };
}

export async function generateMetadata({ params }: Props) {
  const { title } = await getPost(params);
  return { title };
}

export default async function Page({ params }: Props) {
  const { slug, title } = await getPost(params);
  const { default: Post } = await import(`@/markdown/posts/${slug}.mdx`);
  return (
    <Win98Window
      title={`${title} - WordPad`}
      label={title}
      className="win98-document-window"
      contentClassName="win98-document"
      initialHeight="min(70dvh, 720px)"
    >
      <Post />
    </Win98Window>
  );
}
