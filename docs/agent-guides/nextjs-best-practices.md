# Next.js best practices for the blog

Use the App Router docs bundled with the installed Next.js version at `node_modules/next/dist/docs/01-app/`. Consult the online examples alongside the installed docs when the online and locked versions differ. The project instructions follow Boo Chat Extension's approach of mapping responsibilities and linking to focused guides. [Next.js guidance for coding agents](https://nextjs.org/docs/app/guides/ai-agents) · [Boo Chat Extension instructions](https://github.com/xleepy/boo-chat-extension/blob/main/AGENTS.md)

## Static export and routes

Follow the [desktop architecture](../architecture.md). Keep the persistent screen in the root layout and pass the route window through `children`. The FSD Pages layer lives in `src/_pages/` because Next.js reserves `pages/` for its Pages Router.

- Keep `output: "export"` in `next.config.mjs` for GitHub Pages. Server Components run at build time and generate HTML and navigation data. Request-time cookies, Server Actions, ISR, Proxy and request-dependent handlers require a deployment that can run Next.js at request time. [Static export](https://nextjs.org/docs/app/guides/static-exports)
- Enumerate dynamic paths with `generateStaticParams()`. For `[postSlug]`, derive the route list, content and metadata from the same MDX source. Await the `params` promise in the page and in `generateMetadata()`. Check a direct request to a newly added post and the host's 404 response for an unknown slug. [Static parameters](https://nextjs.org/docs/app/api-reference/functions/generate-static-params)
- Keep filesystem and Git history reads in build-time modules such as `src/_pages/desktop/api/posts.ts`. Preserve the source of post dates when changing the build environment. The Pages workflow checks out the full Git history for those reads.
- Use `next/link` with route paths such as `/projects`. Next.js applies `basePath` to those links during the build. Prefer imported image assets, as in the projects page. For a string URL under `public/` or an asset referenced by raw browser markup, verify the prefix in both export modes. [Base path](https://nextjs.org/docs/app/api-reference/config/next-config-js/basePath)
- Keep the static image setup in mind when adding an asset. The project uses `images.unoptimized: true`, so serve a suitably sized file and provide its dimensions and meaningful alt text where applicable. [Image optimization with static export](https://nextjs.org/docs/app/guides/static-exports#image-optimization)

## React boundaries and hydration

- Keep pages and layouts as Server Components by default. Put `'use client'` at the smallest entry point that needs state, event handlers, effects or browser APIs. Pass serializable props across that boundary and compose server-rendered route content through `children` where a client wrapper needs to display it. [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components)
- Match the initial prerender and browser render. Read `window`, geolocation, local storage and client-specific time or motion preferences in an effect or an event handler. Derive values from props and state in render and keep subscriptions and timers in effects with cleanup. [Browser APIs in a static export](https://nextjs.org/docs/app/guides/static-exports#browser-apis) · [Boo Chat React guide](https://github.com/xleepy/boo-chat-extension/blob/main/docs/agent-guides/react-best-practices.md)
- Load browser-only code from a Client Component if it needs `next/dynamic` with `ssr: false`. Use lazy loading for meaningful browser-only or on-demand work, as the weather debug panel does. Keep public data at the client boundary and validate external JSON before depending on its fields. [Lazy loading](https://nextjs.org/docs/app/guides/lazy-loading) · [Boo Chat TypeScript guide](https://github.com/xleepy/boo-chat-extension/blob/main/docs/agent-guides/typescript-best-practices.md)

## Weather and the canvas

- Treat weather as live browser data. Reuse `WeatherProvider` and `useWeather` so the canvas and weather widget share updates. Preserve loading, unavailable and stale weather behavior when touching a consumer.
- Keep the canvas on the existing demand-driven frame loop. Bound per-frame work, dispose of Three.js resources and browser subscriptions, and honor `prefers-reduced-motion`. Check the CSS background fallback and the actual canvas on a wide and narrow viewport when changing scene startup or placement.
- Use the development-only weather panel for preset comparisons. Verify the exported site over HTTP as well, so the first hydration and browser behavior are exercised with production bundles.

## Verify the export

1. Choose the build that matches the check. `npm run build` with `BASE_PATH` unset produces the root-path export. `npm run deploy` produces the Pages-shaped export with `/personal-blog` and is a local build command. Both write to `out/`.
2. Keep lint separate from the build. Run `npm run lint` for code changes and `npm run test:weather` when changing weather, astronomy, or animation behavior.
3. Serve `out/` over HTTP. Use an installed static server that resolves extensionless HTML routes when working offline. For a Pages-shaped export, mount `out/` under `/personal-blog` so the request paths match the built asset URLs. Test direct entry, reload and in-app navigation for the affected route. Check the requested feature in the browser and verify that its `_next/static` assets load successfully.
4. Use the workflow's Node.js version when reproducing CI results. Publication happens through the repository's GitHub Actions workflow.

[Next.js production checklist](https://nextjs.org/docs/app/guides/production-checklist)
