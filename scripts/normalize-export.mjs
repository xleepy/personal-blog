import { copyFileSync, existsSync, globSync } from "node:fs";
import { basename, dirname, join } from "node:path";

// Next 16.2.6 flattens segment names by replacing "/" with ".". On Windows,
// path.relative returns backslashes, so the router requests a missing file
// such as posts/__next.posts.__PAGE__.txt. Keep the original export intact.
if (process.platform === "win32") {
  for (const page of globSync("**/__next.*/__PAGE__.txt", { cwd: "out" })) {
    const source = join("out", page);
    const destination = `${dirname(source)}.${basename(source)}`;
    if (!existsSync(destination)) {
      copyFileSync(source, destination);
    }
  }
}
