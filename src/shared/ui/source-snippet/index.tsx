import { readFile } from "node:fs/promises";
import Code from "./Code";

export async function SourceSnippet({ file }: { file: string }) {
  const source = await readFile(file, "utf8");

  return <Code lang="tsx">{source}</Code>;
}
