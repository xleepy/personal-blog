import { pageMetadata, siteTitle } from "./site";

export const metadata = pageMetadata({
  path: "/",
  title: siteTitle,
  description: "A personal blog inspired by the Windows 98 desktop",
});

export default function Home() {
  return null;
}
