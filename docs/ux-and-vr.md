# UX and VR design guide

Use this guide when designing or reviewing a Pages Lab interaction. Start with the browser window on every route. For immersive experiments, also review comfort, tracking, room placement and performance. Quest 2 is our first headset to test. Detect capabilities at runtime so other devices can use the same experience.

**A first-time visitor should be able to try the main action, recover from a mistake and leave without reading a manual.** In Shape Lab, the first action is getting a block onto the bench. Try it seated, using one hand.

## Design the interaction

These are project applications of the [Laws of UX](https://lawsofux.com/). Use the questions to review a proposed change.

| Principle | Review question | Example |
| --- | --- | --- |
| [Jakob’s Law](https://lawsofux.com/jakobs-law/) and mental models | Does the action behave as its appearance suggests? | Pick a block up where it was grabbed. Show which object will move before the user commits. |
| [Hick’s Law](https://lawsofux.com/hicks-law/) and cognitive load | What can someone do before learning the settings? | Start with a usable default. Keep five common shapes visible and put custom geometry under **More**. Teach the next gesture when it becomes useful. |
| [Miller’s Law](https://lawsofux.com/millers-law/) and chunking | Can people recognise a group instead of remembering a sequence? | Group shapes, colours and tools by purpose. Seven is no menu limit. |
| Proximity, similarity and common region | Can users find the same control again without searching the room? | Keep related controls together and stable. Separate destructive actions from frequently used ones. |
| Selective attention and the Von Restorff effect | What stands out while someone is looking at the object? | Reserve emphasis for the current target, placement preview and warnings. Keep diagnostics optional. |
| [Fitts’s Law](https://lawsofux.com/fittss-law/) | Can users hit the intended control repeatedly with a relaxed arm? | Increase the hit area, leave inactive gaps and offer a ray for distant objects. Check for obstructions from real scene content. |
| [Doherty Threshold](https://lawsofux.com/doherty-threshold/) | How quickly does the user see the result? | Update tracking and grab feedback every XR frame. The 400 ms web interaction heuristic is far too slow for hand motion. Acknowledge slower work immediately. |
| Postel’s and Tesler’s laws | Which mistakes or device differences can the software absorb? | Tolerate small pointing errors. Cancel a lost grab without throwing or deleting the block. Offer undo and confirm destructive bulk actions. |

## Size controls for their viewing distance

**Browser window.** Aim for a 48 × 48 CSS pixel hit area, 12 CSS pixels between controls and 16 CSS pixels for control text. A clickable label can enlarge a checkbox target. Preserve visible keyboard focus, meaningful names, single-tap alternatives to dragging, and access without hover. Keep shared navigation outside experimental transforms and event handlers.

**Immersive space.** Start with a 3° target on the smaller dimension and at least 12 mm of inactive space between targets. These are project design targets informed by [Meta’s hand UI guidance](https://developers.meta.com/vr/design/hands-ui-best-practices/). For a face-on panel, use `minimum width = 2 × distance × tan(1.5°)` in consistent units.

| Viewing distance | Approximate target width, rounded up |
| --- | --- |
| 45 cm | 24 mm |
| 1 m | 53 mm |
| 1.3 m | 69 mm |
| 2 m | 105 mm |

[Shape Lab’s panel](../src/experiments/shape-lab/panel.ts) uses 184 × 80 mm hit areas and 16 mm gaps. Its [geometry test](../tests/shape-lab.test.mjs) uses 1.3 m as a reference distance. Also try the furthest adjustment, corners, oblique views and long labels. Readability and clear sightlines need separate checks.

## Keep the experience comfortable and recoverable

- **Movement.** Let head tracking control the viewpoint. Keep the horizon stable. Avoid forced travel, camera shake and unexpected changes in scale. Change gravity for the blocks while the room stays still. Respect reduced motion. See [Meta’s locomotion guidance](https://developers.meta.com/vr/design/locomotion-best-practices/).
- **Reach.** Put frequent actions in front, within reach with bent elbows. Let people reposition the workspace, retrieve distant objects and use either hand. Offer a one-handed alternative to two-handed gestures. Consider [mid-air fatigue research](https://blog.jhincapie.com/wp-content/uploads/2010/02/ga-final.pdf) when choosing placement.
- **Feedback.** Make targeting, holding, releasing and rejection visually distinct. Pair colour with a name or symbol. Let sound and haptics reinforce a visible result. Test with both off. Use the [W3C XR accessibility guidance](https://www.w3.org/TR/xaur/) for alternative inputs and feedback.
- **Recovery.** Keep exit, undo and recentering easy to locate. Handle input changes, loss of tracking, interruptions and reference-space resets. Preserve the live build across XR exit and re-entry. Explain what survives a page reload.
- **Passthrough.** Enter immersive modes only on user action. Request optional capabilities separately from the minimum needed to start. Support manual placement when room data is absent, stale or declined. Keep close interactions away from boundaries. A virtual bench cannot support weight. See [Meta’s passthrough guidance](https://developers.meta.com/vr/design/mr-health-passthrough/).
- **Privacy.** Keep room geometry in memory. Explain what gets saved, keep build data separate from anchor handles and provide a way to remove each. Avoid including room data in diagnostics reports.

## Protect frame time and session state

- Use the session’s reported refresh rate where available. A frame at 90 Hz lasts about 11.1 ms, or 13.9 ms at 72 Hz. These are budgets. Measure results on hardware with a busy scene and watch for repeated late frames. See [Meta’s WebXR profiling workflow](https://developers.meta.com/vr/documentation/web/webxr-perf-workflow/).
- Keep tracking and physics out of React’s per-frame render path. Use fixed simulation steps, cap catch-up after interruptions, let resting bodies sleep and reuse geometry. Profile draw calls, shadows and collisions before raising object limits.
- Load immersive dependencies on the experiment route. Handle unsupported modes and rejected requests without losing the browser preview. Pause interaction when focus is lost. Clean up input listeners, hit tests, animation loops, physics and graphics resources on exit or unmount as appropriate. Follow the [WebXR session lifecycle](https://developer.mozilla.org/en-US/docs/Web/API/WebXR_Device_API/Lifecycle).

## Review a change

Run the relevant checks with Node 24. The [README](../README.md#headset-browser-checks) covers local setup.

| Check | What it covers | Where to extend it |
| --- | --- | --- |
| `npm run build` | TypeScript and production bundling | Keep assets working beneath `/pages-sandbox/`. |
| `npm test` | Shape geometry, stacking, cancellation, undo, saves and panel target maths | [Shape Lab unit tests](../tests/shape-lab.test.mjs) |
| `npm run check:vr` | Rendered browser controls at three window sizes, plus simulated Quest 2 sessions and input | [Browser checks](../tests/vr-check.mjs) and [IWER scenarios](../tests/headset.mjs) |

The browser check discovers new experiment cards. Add explicit steps for states that need interaction. The immersive test uses a single emulated view. It cannot establish stereo comfort, real tracking quality or headset performance. The [CI workflow](../.github/workflows/deploy.yml) treats `check:vr` findings as warnings. Unit tests and the build still gate deployment.

### Physical headset checklist

Use the items relevant to the change. Mark anything untested explicitly.

- [ ] Navigate from home, resize the browser, switch experiments and return using only a pointer.
- [ ] Try the first action without instructions. In Shape Lab, aim to create the first block within ten seconds of entering the room.
- [ ] Try seated and standing positions, each hand, controller and pinch. Check labels, reach and fatigue during repeated use. Stop if uncomfortable.
- [ ] Build a tall stack. Check the controls behind it, retrieve a dropped object, undo a deletion and find the exit.
- [ ] Interrupt a grab, switch input sources, open the system menu and re-enter. Check for accidental throws, duplicate objects and lost work.
- [ ] Try denied room access and manual placement. Where supported, check mapped surfaces, passthrough switching, pin restoration and removal.
- [ ] Compare an idle scene with a busy one. Record the session rate, observed frame timing, load and any recurring stutter.

## Refine the guidance

When a test or observation changes a recommendation, update the affected section and its regression check together. Record the evidence below if it explains a decision a future contributor might otherwise reverse. Include the device or emulator, reproduction steps, observed problem, change and remaining uncertainty.

| Evidence | Decision | How to revisit |
| --- | --- | --- |
| Quest 2 emulation, December 2026. A straight controller ray towards **Room** could intersect the starter pyramid. | Raised the control panel so the starter build leaves the button reachable. | [The emulator](../tests/headset.mjs) now switches to the studio and back. Recheck sightlines after changing the panel or starter scene, including seated and standing use on a physical headset. |
