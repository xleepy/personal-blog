# AGENTS.md

The personal blog uses the Next.js 16 App Router, React 19, strict TypeScript and Tailwind CSS 4. It exports static pages to GitHub Pages. Use `package-lock.json` for exact dependency versions and `.nvmrc` for the local and CI Node.js version.

<!-- BEGIN:nextjs-agent-rules -->

## Next.js documentation

Before changing Next.js code or configuration, read the relevant App Router guide under `node_modules/next/dist/docs/01-app/`. Those docs match the version installed in the checkout.

<!-- END:nextjs-agent-rules -->

Use the [Next.js best practices](docs/agent-guides/nextjs-best-practices.md) for the blog's export, hydration, assets and verification.

## Project structure

Read the [architecture guide](docs/architecture.md) for the Feature-Sliced Design boundaries. Use relative imports inside a slice and its public entry points from other layers. ESLint checks TypeScript imports with `blog/slice-imports`.

- `src/app/` owns Next.js routes, metadata and `globals.css` (Tailwind CSS 4 and the desktop theme). Keep the desktop mounted in the root layout.
- `src/_pages/desktop/` owns the single screen, its windows and taskbar. Register linked windows in `model/desktop-windows.ts` via `desktopPageShortcuts`. Reuse the existing window controls.
- `src/widgets/city/ui/canvas/` owns the Three.js scene and city simulation. The city widget owns solar time and debug controls. The city and taskbar share live data through `src/entities/weather/`.
- `src/markdown/posts/` contains MDX posts with YAML frontmatter. `src/_pages/desktop/api/posts.ts` reads metadata during the build. Keep the source listings in the holidays and Pomodoro widgets' `server.tsx` entries in sync with their files.
- `src/shared/api/holidays/` is generated from OpenAPI. Regenerate it with `npm run generate-holidays-api` when the schema changes.

## Working in the project

- Use `@/` for imports rooted in `src/`. Default-export named page and layout functions. Use Next.js named exports for route metadata and static parameters.
- Keep render logic pure and validate the fields you consume at file and network boundaries. Use the existing loading and error states when extending a feature.
- Name inputs for their domain role and compound conditions for the decision they express. Use a local boolean for a decision used in one place. Extract a named function when callers share a rule or when its branches obscure the main flow. Keep straightforward guards inline.
- Preserve check precedence, short-circuit evaluation and side-effect order. Re-evaluate a condition after an `await` when its inputs can change.
- Avoid long `else if` chains. Use early returns for unavailable options, invalid inputs and completed cases to keep the main path flat. Use a lookup when a fixed key determines the result. Avoid nested ternaries and conditional expressions embedded in arithmetic.
- Write every `if`, `else if` and `else` body as a braced block on separate lines, including early returns, `continue` and single assignments. In JavaScript, including inside inline callbacks, reserve ternaries for a single choice between two short values.
- Keep JSX where it is rendered, including lists built with `map` or `Array.from`. Extract rendered JSX into a variable only for a concrete reason, such as memoization or reuse at multiple render sites.
- Use `&&` for conditional JSX and `||` for fallbacks when every falsy value should use the default. Keep ternaries out of JSX values, including props. Calculate values in an inline callback before returning its JSX when needed.
- Check JSX props when writing and reviewing code. The ESLint rule `blog/jsx-props` puts each prop on its own line when an opening tag spans multiple lines, ends past column 100, or has four or more props. Put the closing `>` or `/>` on its own line too.
- For a repository-wide readability pass, inventory tracked code and review application code, tests, scripts, styles, shaders and configuration. Change generated code through its source schema or generator when needed.
- Explain why the main readability changes help and report which checks passed.
- If tasks are already running in parallel across the same repository, use one worktree and branch per task to isolate edits and build outputs. Check the task's base and preserve edits in the original working tree.
- Use `npm run dev` for the local preview. It selects Webpack and caps the Node.js old generation. Stop the preview before changing the bundler or project root. During build diagnostics, run one compiler at a time and monitor the whole process tree, system memory pressure, swap and free disk space. Stop the run if memory pressure or swap rises rapidly.
- Ask for clarification when project direction, architecture or feature scope depends on a material choice that the repository and task do not resolve.

### Reuse and update existing code

- Before implementing or refactoring, trace the affected behavior from its normal entry point. Inspect the module that owns it, its callers and tests. Search by behavior as well as by identifier.
- Reuse the existing function, component or API when its contract fits. Adapt it in its owning module when a small change can serve the affected callers. Use a small adapter when the difference is in data shape.
- When the existing implementation can be simplified to serve both current and new use cases, update it at the source. Migrate the affected callers in the same change. Remove superseded code after checking its remaining usages.
- Consolidate implementations that enforce the same rule. Keep separate implementations when their rules differ or sharing would require unrelated flags, tighter coupling or imports across slice boundaries.
- Preserve the behavior existing callers rely on, including defaults, errors and side-effect order. Verify the affected entry points and briefly explain why the chosen reuse, adaptation or rewrite improves the code.

## Weather and scene reviews

Use the [city performance guide](docs/agent-guides/city-performance.md) when profiling or changing rendering performance.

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
