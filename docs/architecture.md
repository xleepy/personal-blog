# One desktop, multiple URLs

The root layout renders `DesktopPage` once. Its client component `Desktop` keeps the open windows, stacking order and focus across Next.js link navigation. The current route supplies the document through `children`.

| URL | Document window |
| --- | --- |
| `/` | None. The desktop is already in the layout. |
| `/posts` | Recent Posts explorer, with links to every post in its static HTML |
| `/about` | About Me |
| `/projects` | My Projects |
| `/[postSlug]` | An MDX post in WordPad |

Each URL has its own static HTML and metadata for direct visits. Direct visits to exported `.html` aliases keep the query and fragment while switching to the canonical URL. Paint and Minesweeper use local window state. A full reload starts a fresh desktop.

The desktop owns the explorer so opening a document keeps the file list and its position. From a document, the Recent Posts shortcut brings the explorer forward without leaving the document. This preserves interactive state such as a running timer. From the home screen the shortcut navigates to `/posts`. Explorer timestamps use UTC so static HTML and hydration agree across time zones.

## Layer map

In [Feature-Sliced Design](https://feature-sliced.design/), a layer defines which dependencies are allowed. A slice groups code for one part of the product. Within a slice, segments such as `ui`, `model` and `api` hold rendering, state and data access.

| Layer | Location under `src/` | Responsibility |
| --- | --- | --- |
| App | `app/` | Next.js route adapters, root HTML, metadata, global styles and static parameters |
| Pages | `_pages/desktop/` | The whole screen, window manager, taskbar, local apps, document windows and post catalogue |
| Widgets | `widgets/city/` | Background scene, simulation, solar time and development controls |
| Widgets | `widgets/holidays/`, `widgets/pomodoro/` | Interactive examples embedded in posts |
| Entities | `entities/weather/` | One live forecast shared by the city and taskbar through `WeatherProvider` |
| Shared | `shared/api/holidays/`, `shared/ui/source-snippet/` | Generated API client and build-time source rendering |

The App Router doubles as the App layer here. The underscore in `_pages` avoids the [Next.js Pages Router naming conflict](https://feature-sliced.design/docs/guides/tech/with-nextjs). Keep desktop-specific interactions in the page until another consumer needs them. Introduce a Features slice when a user action needs to be shared.

### Imports

- Import lower layers through their public entry points, for example `@/widgets/city` or `@/entities/weather`. Layers can be skipped.
- Use relative paths inside a slice. Compose sibling slices in the layer above them. App and Shared are organized by segment and have no slices.
- Keep build-time filesystem reads out of client imports. The example widgets expose a separate `/server` entry for their source listings. The desktop entry is consumed by server routes.
- `npm run lint` checks layer direction, sibling isolation and slice entry points for literal TypeScript imports and re-exports. Review MDX imports and dynamic paths when changing content.

## Making changes

**Add a linked window.** Build its content in `_pages/desktop/ui/` using the existing window shell. Export it from the desktop index. Add a route and metadata in `app/`, then register the URL in `desktopPageShortcuts` in `_pages/desktop/model/shortcuts.ts`. The desktop, Start menu and sitemap use the same list. Check direct entry, window close, Back and navigation with another app open.

**Add a post.** Create `markdown/posts/<slug>.mdx` with a nonempty YAML `title` and an optional `description` for search results and link previews. Choose a slug distinct from existing routes. The build discovers slugs and titles there. Recent Posts uses the last Git author date for each file and falls back to its modification time outside Git. Keep the content paths stable so the history stays available. `mdx-components.tsx` supplies common typography.

**Embed an example.** Import its widget in MDX. To show the implementation, list the permitted files in the widget's server entry and render them with the shared snippet component. Verify the rendered code after moving files.

**Change the city.** Start in `widgets/city/ui/AppCanvas.tsx`. The scene lives under `ui/canvas/`, with street simulation in `metropolis/`. See the [cloud profiles](weather-clouds.md) and [replay controls](../README.md#replaying-the-city). Run `npm run test:weather` for simulation and rendering changes.

See the [Next.js guide](agent-guides/nextjs-best-practices.md) for hydration, asset paths and HTTP export checks.
