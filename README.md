# [My Blog 98](https://xleepy.github.io/personal-blog/)

The blog runs on a single Windows 98 desktop. Open [Recent Posts](https://xleepy.github.io/personal-blog/posts) to browse the catalogue. Opening a post, About Me or My Projects changes the URL and the document window. Other windows and the animated city stay mounted during in-app navigation.

## Architecture

The project follows [Feature-Sliced Design](https://feature-sliced.design/). Start with [the architecture guide](docs/architecture.md) for the layer map, import rules and instructions for adding windows and interactive posts.

Next.js exports static HTML for each URL. `npm run build` targets the site root. `npm run deploy` builds locally with the GitHub Pages prefix `/personal-blog`. Both write to `out/`. GitHub Actions publishes pushes to `main`.

Both exports include a sitemap, robots.txt and page-specific sharing metadata. On Windows the postbuild step copies nested Next.js page segments to the filenames requested during link prefetching.

## Local development

Use `nvm use` to select the Node.js version shared with CI. Run `npm ci`, `npm run lint` and `npm test` before building. The test suites run sequentially with one worker.

Use `npm run dev` to start the weather preview. It runs Next.js with Webpack to avoid the Turbopack dev server that exhausted memory while recompiling the home page. Node limits the old generation of its JavaScript heap to 2 GiB per process. Native allocations and other processes can still use additional memory.

`npm run build` and `npm run deploy` use Turbopack with the blog directory as the project root and up to two workers for static page generation. Stop the dev server before changing the project root or investigating a stalled build. If memory pressure or swap grows rapidly, stop the command before retrying.

## Browser tests

Install Playwright's Chromium once with `npx playwright install chromium --no-shell`, then run `npm run test:e2e`. Playwright starts its own local preview. The tests cover desktop navigation, post discovery without JavaScript, mobile Paint, both interactive posts and location permission changes. The Prague fallback test uses a mocked forecast and requires a WebGL2 context to confirm the snow mesh reaches the renderer.

Failed browser tests leave a `trace.zip` in the test's subdirectory under `test-results/`. Open the archive with `npx playwright show-trace <path-to-trace.zip>`.

## JSX formatting

Install the [ESLint extension for VS Code](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint). This workspace uses ESLint as the JavaScript, TypeScript, JSX and TSX formatter on save. The separate `source.fixAll.eslint` action is disabled for these files to avoid running ESLint twice.

ESLint puts each prop on its own line when an opening tag spans multiple lines, ends past column 100, or has at least four props. Run `npm run lint -- --fix` to apply the same fixes from the terminal.

## Replaying the city

In development, choose a fixed date, time and forecast, enter a city number (seed) and press **Начать заново**. This resets residents, vehicles, elapsed time and accumulated snow. Production chooses a random seed. Live forecasts and clock changes can affect a replay.

Use **Пауза** and **Шаг +0,1 с** to inspect boarding or a crossing. The city runs at 60 simulation ticks per city second. **Смена суток** advances the sun by the selected number of minutes per city second. It pauses with the city. Selecting another date or time ends the cycle. Rain and falling snow have a separate animation clock.

## Resident interactions

Open **Общение жителей** in the development panel. **Запустить пример встреч** restarts city 4470 on a clear Saturday and zooms in on the park. **Рассмотреть** pauses at an active encounter. Use the single-step button to inspect gestures, then resume with the speed selector. The camera stays at the inspected location until you choose another focus or reset the view.

Choose an encounter type in the one-time pause selector to zoom in automatically when it happens. The panel shows the six most recent encounters, each resident’s activity, personality and contacts. Labels are optional. Residents can greet each other while walking, stop to chat away from crossings, talk while waiting for the bus and share a bench. A greeting can continue as a conversation at a table. New acquaintances become friends after three conversations. Each city restart clears these memories and any plans to meet.

In the example, look for a group of three at the bus stop in the first second and residents 4 and 6 at the café around 20 seconds. They arrange a walk, head home briefly and meet again in the park. Friends can also leave a bench together or agree to meet after passing on the path. If rain interrupts the trip to a shared bench, friends release their seats and head home. They can try again once if both get home and the benches dry before the plan expires.

Try these scenes at the example's fixed date, weather and time. Enter a different city number and press **Начать заново** to keep those settings. Each **+5 с** step advances the city while paused.

| City | Elapsed time | What to look for |
|---|---|---|
| 4470 | 20 s | Switch **Фокус** between **Чтение** and **Шахматы** at any zoom above 1×. Try **Музыка и мяч** at 2.5× for the guitarist and two listeners. |
| 4471 | 15 s | Two children play catch on the lawn while an adult watches. |
| 531021 | 50 s | Resident 12 brings fruit to resident 4. Press **Рассмотреть** during the greeting, then step forward to see them go inside. |

The resident panel tracks hunger, fatigue, need for company and discomfort. Residents remember where they last ate or bought fruit, including lunch breaks during a shift. A resident who brings fruit home at bedtime can eat it after waking up. At the bus stop, the roof offers shelter and sitting on the bench helps residents rest.

A visitor waits at the door if either friend has just finished another conversation. The walk counts toward the eight-second pause. The last tray at the stall triggers a delivery request. Patient customers can wait for an approaching van, and others can try the café. These choices and memories reset with the city.

Work and school follow the local calendar. Open a weekday at noon to see colleagues take a coffee break. The fruit stall opens at 08:00, accepts shoppers from 09:00 and closes after serving its last queue at 18:00. Delivery vans restock it through the receiving hatch.

In autumn, visitors collect leaves on the lawn. In winter, set snow cover to at least 50% and restart in daylight to watch the snowman take shape. Try a thunderstorm to see walkers hurry under cover, then switch to clear weather. Benches take 18 city seconds to dry.

## Conditions

Use early returns to keep the main path clear. Give separate names to the inputs of a decision or calculation. ESLint indents blocks by two spaces, enforces braced, multiline control flow, disallows nested ternaries and flags redundant `else` branches after a return. Run `npm run lint -- --fix` to apply available fixes.
