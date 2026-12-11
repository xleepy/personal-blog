import { postsHref } from "@/_pages/desktop";
import { pageMetadata } from "../site";

export const metadata = pageMetadata({
  path: postsHref,
  title: "Recent Posts",
  description: "Browse the latest posts, interactive React examples and source code on My Blog 98.",
});

export default function PostsPage() {
  // The root desktop keeps the explorer mounted when a post opens in WordPad.
  return null;
}
