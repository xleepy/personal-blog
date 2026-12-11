# City rendering performance

`AppCanvas.tsx` requests about 24 frames per second while the page is visible. The street simulation advances in fixed 60 Hz ticks. Keep those clocks separate. Preserve the demand-driven canvas, including redraws after a change in reduced motion and after the tab becomes visible. [React Three Fiber scaling performance](https://r3f.docs.pmnd.rs/advanced/scaling-performance)

## Development captures

The **Performance** tab records ten seconds of CPU and GPU timings, intervals between submitted frames, draw calls and triangles. Counts include the offscreen sky and main scene. The JSON includes scene settings, the effective weather, the clock and city state at the start of each segment, camera and buffer sizes. Use those settings to repeat a measurement, and allow the scene to warm up before recording.

If the settings or viewport change, the export starts a segment at the next captured frame and includes a summary for each segment. Compare matching segments when a recording mixes conditions. Use the top-level summary for the whole capture.

## Compare production builds

- Match the measurement to the problem. Separate startup, CPU work, GPU time and gaps between submitted frames. A steady 24 Hz can hide substantial differences in GPU cost. Callback timestamps alone cannot establish when frames reached the display.
- Serve the baseline and candidate exports over HTTP. For steady animation, warm both builds, repeat matched pairs and alternate their order. Record the browser, actual GPU, viewport, device pixel ratio (DPR), drawing buffer size and sample counts. Match weather, wind, clock, seed and camera. A mobile viewport on a desktop GPU only exercises the narrow layout and shader settings.
- Report the mean, 95th percentile (p95) and variation across pairs. For a pooled p95, combine the samples before calculating the percentile. If GPU timers are available, time the whole frame across both renders, read results asynchronously and discard samples affected by a disjoint event, which invalidates timing. Separate pass timings can overlap or track each other on some drivers. Check attribution by isolating work. [Khronos WebGL 2 timer queries](https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/)

## Choose the next experiment

- For cloudy scenes, profile `SkyDome.tsx` first. Its sky texture has a 230,400-pixel budget at any aspect ratio. The main render composites that texture at display resolution. Reusing a warmed sky texture briefly can isolate the cost of updating it. Check moving cloud edges, internal shadows and sunlight at matching cloud offsets when changing quality or cadence.
- Changing DPR affects the main render and can soften buildings and people. The sky budget uses CSS dimensions. Compare at a fixed viewport before changing defaults. When counting draws with `renderer.info`, account for its reset on each render. [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html)
- Static scenery already shares geometry by layer. Moving actors use instancing. If CPU time dominates, profile simulation, painting and precipitation separately. If uploads matter, try `addUpdateRange` for the active portion of an instance buffer. Ranges count scalar components, so each matrix takes 16. Measure the result against full uploads. [Three.js BufferAttribute](https://threejs.org/docs/pages/BufferAttribute.html)

## Reference measurement

On an Apple M4 Pro at 1440 × 900 CSS pixels, DPR 2 and 60 km/h wind, reducing desktop cloud samples from 36 to 24 lowered pooled overcast GPU p95 from 6.59 to 5.71 ms across three pairs. All three improved. With broken clouds, only two of four pairs improved. Frame cadence stayed near 24 Hz. Below 600 CSS pixels both builds used 22 samples. Recheck on the target hardware before generalizing.
