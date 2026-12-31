# City rendering performance

`WeatherCanvas.tsx` checks WebGL 2 on the actual canvas before loading `CityScene.tsx`. Keep the CSS sky and desktop usable while the renderer loads. With `KHR_parallel_shader_compile`, `CityFrameSchedule.tsx` waits for the sky and city programs before requesting the first frame. Compare cold profiles and reloads separately. Check a Start click during compilation as well as time to first draw.

The schedule requests about 24 frames per second while the page is visible. The street simulation advances in fixed 60 Hz ticks. Keep those clocks separate. Pause when a maximized window covers the entire background. Check for exposed areas after scrolling and when safe-area insets change without a viewport resize. Exclude paused time from measured frame intervals. Preserve the demand-driven canvas, including redraws after a change in reduced motion and after the city becomes visible again. [React Three Fiber scaling performance](https://r3f.docs.pmnd.rs/advanced/scaling-performance)

## Development captures

The **Performance** tab records ten seconds of CPU and GPU timings, intervals between submitted frames, draw calls and triangles. Counts include the main scene and any offscreen sky and shadow passes. The JSON includes scene settings, the effective weather, the clock and city state at the start of each segment, camera and buffer sizes. Use those settings to repeat a measurement, and allow at least four seconds for a clear sky to settle before recording steady animation.

If the settings or viewport change, the export starts a segment at the next captured frame and includes a summary for each segment. Compare matching segments when a recording mixes conditions. Use the top-level summary for the whole capture.

## Compare production builds

- Match the measurement to the problem. Separate startup, CPU work, GPU time and gaps between submitted frames. A steady 24 Hz can hide substantial differences in GPU cost. Callback timestamps alone cannot establish when frames reached the display.
- Serve the baseline and candidate exports over HTTP. For steady animation, warm both builds, repeat matched pairs and alternate their order. Record the browser, actual GPU, viewport, device pixel ratio (DPR), drawing buffer size and sample counts. Match weather, wind, clock, seed and camera. A mobile viewport on a desktop GPU only exercises the narrow layout and shader settings.
- Report the mean, 95th percentile (p95) and variation across pairs. For a pooled p95, combine the samples before calculating the percentile. If GPU timers are available, time the whole frame across all passes, read results asynchronously and discard samples affected by a disjoint event, which invalidates timing. Separate pass timings can overlap or track each other on some drivers. Check attribution by isolating work. [Khronos WebGL 2 timer queries](https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/)

## Choose the next experiment

- For cloudy scenes, profile `SkyDome.tsx` first. Its sky texture has a 186,624-pixel budget for broken lower clouds in daylight and 230,400 otherwise. A settled sky reuses its texture when cloudless or in calm air, including the fallback when the forecast is unavailable. Test wind starting again and a resize across 600 CSS pixels. The main render composites the sky and draws the solar disc at display resolution. Check moving cloud edges, internal shadows and sunlight at matching cloud offsets when changing quality or cadence.
- `citySunlight.ts` fits a depth map of up to 896,000 pixels to the visible ground. It draws casters after the street moves, only when direct light can reach the ground. Compare low and high Sun angles, a portrait resize, and a night frame. The sky texture's alpha channel controls how much light reaches both the disc and the ground through moving clouds.
- At night, `metropolis/nightLighting.ts` projects a shared 512 × 512 light map onto surfaces and actors. Lamp positions come from the same geometry that draws each bulb. The map only changes with the layout. Dusk changes its strength and adds one draw for all halos. Check a pedestrian walking past a lamp, wet pavement, snow and fog.
- Changing DPR affects the main render and can soften buildings and people. The sky budget uses CSS dimensions. Compare at a fixed viewport before changing defaults. When counting draws with `renderer.info`, account for its reset on each render. [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html)
- Static scenery already shares geometry by layer. Moving actors use instancing. If CPU time dominates, profile simulation, painting and precipitation separately. If uploads matter, try `addUpdateRange` for the active portion of an instance buffer. Ranges count scalar components, so each matrix takes 16. Measure the result against full uploads. [Three.js BufferAttribute](https://threejs.org/docs/pages/BufferAttribute.html)

## Reference measurement

On an Apple M4 Pro at 1440 × 900 CSS pixels, DPR 2 and 60 km/h wind, reducing desktop cloud samples from 36 to 24 lowered pooled overcast GPU p95 from 6.59 to 5.71 ms across three pairs. All three improved. With broken clouds, only two of four pairs improved. Frame cadence stayed near 24 Hz. Below 600 CSS pixels both builds used 22 samples. Recheck on the target hardware before generalizing.

## Startup and frame cost on Windows

The benchmark compared the `4025a1b` export (A) with the deferred city renderer at `ac9da1f` (B) over local HTTP under `/personal-blog`. It used Node.js 22.23.4, Chrome 159.0.8154.113 and an RTX 4070 Ti SUPER (ANGLE D3D11). The default camera used a 1440 × 900 viewport and drawing buffer at DPR 1. Each timing test ran in three pairs, alternating the order (AB, BA, AB).

Cold starts used fresh browser profiles with the forecast unavailable and `KHR_parallel_shader_compile` enabled. The harness clicked Start about 1.05 s into navigation. Median time from pointer down to menu insertion in the DOM fell from 1,910 ms to 3.6 ms. This measures a specific input during compilation and excludes presentation. The median longest main-thread task fell from 2,110 to 484 ms. The median first WebGL draw moved from 2,723 to 2,811 ms. Initial JavaScript fell from 513,324 to 177,296 gzip bytes. With WebGL available, the total including deferred chunks rose to 515,076 bytes.

For steady animation, the harness fixed the seed to 4470 in both served bundles and froze the clock at 10:00 UTC on 15 June 2026 or 11:00 UTC on 20 December 2026 with Prague coordinates. Each four-second sample started after at least 4.25 s of warm-up. The table shows mean / pooled p95 in milliseconds over 291 frames per build per row. GPU queries covered all passes. CPU time covers instrumented animation callbacks that submitted draws.

| Scene | GPU before | GPU after | CPU before | CPU after | Frame interval before | Frame interval after |
| --- | --- | --- | --- | --- | --- | --- |
| June noon, forecast unavailable | 3.34 / 7.78 | 2.22 / 5.01 | 1.105 / 1.60 | 1.042 / 1.50 | 40.91 / 47.8 | 40.99 / 48.4 |
| December daylight, snow 4 mm/h, wind 20 km/h | 2.77 / 6.49 | 2.43 / 5.98 | 1.281 / 1.70 | 1.235 / 1.70 | 41.06 / 48.1 | 41.03 / 48.1 |

GPU mean and p95 improved in two of three pairs in both scenes. Mean GPU time ranged from 1.37–4.90 ms before and 2.17–2.26 ms after for the fallback, and 2.65–2.94 ms before and 1.77–2.85 ms after for snow. Draw and upload counts were consistent across pairs.

- The settled fallback skipped all 291 offscreen sky draws. Moving clouds still drew every frame.
- Each daylight sample avoided four 97,344-byte glass color uploads.
- The 1,395 double-sided flakes took one draw instead of two, saving 11,160 submitted triangles per frame.
- Across three two-second intervals with maximized Paint, the city submitted zero frames, down from 146. Restoring Paint resumed drawing.

A separate image comparison synchronized forecast readiness, random sequences and the simulation step (1/24 s). Captures at frames 1, 104 and 111 covered the unavailable forecast, snow, clear sky, wind, night, portrait wind, rain, dusk and calm overcast. The portrait viewport was 390 × 844 at DPR 2 (780 × 1688 buffer) on the same desktop GPU. All first frames matched. Across the 27 pairs, 80 of 35,053,920 pixels differed by at most 2 out of 255 per channel. All three snow frames matched exactly.
