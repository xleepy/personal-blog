import Win98Window from "./Win98Window";

export async function PostWindow({ slug, title }: { slug: string; title: string }) {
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
