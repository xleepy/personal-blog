# AGENTS.md

The personal blog uses the Next.js 16 App Router, React 19, strict TypeScript and Tailwind CSS 4. It exports static pages to GitHub Pages. Use `package-lock.json` for exact dependency versions and `.nvmrc` for the local and CI Node.js version.

<!-- BEGIN:nextjs-agent-rules -->

## Next.js documentation

Before changing Next.js code or configuration, read the relevant App Router guide under `node_modules/next/dist/docs/01-app/`. Those docs match the version installed in the checkout.

<!-- END:nextjs-agent-rules -->

Use the [Next.js best practices](docs/agent-guides/nextjs-best-practices.md) for the blog's export, hydration, assets and verification.

## Project structure

- `src/app/` owns routes, layouts and metadata. `src/app/layout.tsx` composes the desktop, shared weather provider, background and taskbar weather widget.
- `src/components/` owns the desktop interface. Update `desktopPageShortcuts` in `src/components/desktop-windows.ts` when a page needs a desktop shortcut and Start menu entry.
- `src/components/canvas/` owns the Three.js and React Three Fiber scene. `src/hooks/` contains browser state such as live weather and local solar time.
- `src/markdown/posts/` contains MDX posts with YAML frontmatter. `src/utilts/fileUtils.ts` reads content and metadata during the build.
- `src/api/holidays/` is generated from OpenAPI. Regenerate it with `npm run generate-holidays-api` when the schema changes.
- `src/app/globals.css` owns the Tailwind CSS 4 configuration and theme variables. Reuse the desktop's existing controls and styles.

## Working in the project

- Start with the affected route, shared component or data boundary. Reuse existing interfaces when they cover the change and preserve their callers' behavior.
- Use `@/` for imports rooted in `src/`. Default-export named page and layout functions. Use Next.js named exports for route metadata and static parameters.
- Keep render logic pure and validate the fields you consume at file and network boundaries. Use the existing loading and error states when extending a feature.
- Give decisions and their inputs descriptive names. Extract a function when several conditions contribute to a calculation. Avoid nested ternaries and conditional expressions embedded in arithmetic.
- Prefer early returns when they simplify control flow. Handle unavailable options, invalid inputs and completed work first, then keep the main path flat.
- Write every `if`, `else if` and `else` body as a braced block on separate lines, including early returns, `continue` and single assignments. Reserve ternaries for a single choice between two short values.
- Check JSX props when writing and reviewing code. The ESLint rule `blog/jsx-props` puts each prop on its own line when an opening tag spans multiple lines, ends past column 100, or has four or more props. Put the closing `>` or `/>` on its own line too.
- If tasks are already running in parallel across the same repository, use one worktree and branch per task to isolate edits and build outputs. Check the task's base and preserve edits in the original working tree.
- Use `npm run dev` for the local preview. It selects Webpack and caps the Node.js old generation. Stop the preview before changing the bundler or project root. During build diagnostics, run one compiler at a time and monitor the whole process tree, system memory pressure, swap and free disk space. Stop the run if memory pressure or swap rises rapidly.
- Ask for clarification when project direction, architecture or feature scope depends on a material choice that the repository and task do not resolve.

## Weather and scene reviews

- Keep frame clocks, crossing decisions and traffic transitions in the city simulation. Let React Three Fiber components own mesh updates, visual transforms and resource lifetimes.
- Name conditions for the decision they represent. Put shared rules in the module that owns the relevant state, such as traffic deciding when a car has completed a turn or the weather preview deciding which settings override live data.
- Express precedence with ordered checks and use lookups for fixed values such as cloud shape parameters. Check combinations when the ordering differs by outcome, such as fog affecting grip while rain determines clothing.
- Exercise the production frame step in scene tests. Check affected transitions at their boundaries, including a redraw during reduced motion, a resumed tab, or a crossing that becomes available.

## Commands

| Command | Description |
|---|---|
| `npm ci` | Install the versions recorded in the lockfile |
| `npm run dev` | Start development mode and its weather debug panel |
| `npm run build` | Build the root-path static site into `out/` with `BASE_PATH` unset |
| `npm run start` | Serve the existing `out/` directory over HTTP with `npx serve@latest` |
| `npm run deploy` | Build into `out/` with the GitHub Pages prefix `/personal-blog` |
| `npm run lint` | Run the repository's ESLint configuration |
| `npm run lint -- --fix` | Apply ESLint fixes, including JSX prop formatting |
| `npm test` | Run ESLint rule, app and weather tests sequentially |
| `npm run test:app` | Check calendar requests, countdowns and window bounds |
| `npm run test:eslint` | Test the project's ESLint rules |
| `npm run test:weather` | Run the weather and rendering tests using Node's test runner |
| `npm run generate-holidays-api` | Regenerate the holidays client from its OpenAPI schema |

Run `npm run lint` after changes and select the tests relevant to the behavior you changed. Check an export over HTTP when changing routes, assets or browser startup. The GitHub Actions workflow publishes `out/` to `gh-pages` on pushes to `main`.
