import { AboutWindow } from "@/_pages/desktop";
import { pageMetadata } from "../site";

export const metadata = pageMetadata({
  path: "/about",
  title: "About me",
  description: "Meet the frontend developer behind My Blog 98 and find my work on GitHub.",
});

export default function AboutPage() {
  return <AboutWindow />;
}
