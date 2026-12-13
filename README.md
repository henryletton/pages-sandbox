# Pages Lab

A collection of independent browser experiments built with **React, TypeScript, Vite, and plain CSS**. The main page links to each experiment, and shared navigation always stays outside the experiment itself.

| Experiment     | URL hash           | What it does                                                                                                       |
| -------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Cookie Monster | `#/cookie-monster` | Ask for one browser detail per cookie, animate eating, inspect saved crumbs, or forget them all                    |
| Confusing UX   | `#/confusing-ux`   | Scroll-driven colour, random-position typing, squashing/stretching, rotation, and deliberately misleading controls |
| Can’t Stop     | `#/cant-stop`      | Standard shared-screen 2–4 player dice game, with bank/bust decisions, column claims, victory, and local autosave  |
| Local Chat     | `#/local-chat`     | WebGPU chat with explicit model downloads, local conversations, model switching, and streamed replies             |
| So Clover!     | `#/so-clover`      | Exchange word-association puzzles with 1–3 downloaded models and score each partnership out of 12                 |
| Shape Lab      | `#/shape-lab`      | Build, stack, resize and recycle blocks on screen, in VR or in passthrough                                       |

Hash URLs support bookmarks, refresh, and browser back/forward on GitHub Pages without server routing. Each experiment has its own component, styles, and supporting logic under `src/experiments/`.

Before changing an interface, see the [UX and VR design guide](docs/ux-and-vr.md) for design principles, headset review steps and how to refine the guidance.

## Local development

Install [Node.js 24 LTS](https://nodejs.org/en/download) with npm, then reopen your terminal. From this directory:

```powershell
npm.cmd install
npm.cmd run dev
```

Open the local URL printed by Vite (usually `http://127.0.0.1:5173`). Changes update automatically. On Windows, `npm.cmd` also avoids PowerShell script execution-policy issues; `npm` works in other shells.

```powershell
npm.cmd run check    # TypeScript checks
npm.cmd run check:vr # Headset navigation and control checks in a local browser
npm.cmd test         # Game rules, local chat, Shape Lab physics and spatial targets
npm.cmd run build    # TypeScript checks + production files in dist/
npm.cmd run preview  # Serve the production build locally
```

After the first install, use `npm.cmd ci` for a clean install matching the committed lockfile.

If a portable Node runtime has been prepared under the ignored `.tools` folder, use it in a PowerShell session without a system installation:

```powershell
$nodeDir = Get-ChildItem -LiteralPath .tools -Directory -Filter 'node-v24.*-win-x64' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$env:Path = "$($nodeDir.FullName);$env:Path"
npm.cmd run dev
```

## Headset browser checks

The homepage and shared navigation run in a regular headset browser window. The homepage shortcuts and experiment switcher both use the experiment registry. Keep actions usable with a single pointer, provide a tap alternative to dragging, and avoid controls that appear only on hover. Respect reduced motion and keep a visible way out of each experiment. Inside an immersive session, [size targets by viewing distance](docs/ux-and-vr.md#size-controls-for-their-viewing-distance).

Run `npm run check:vr` after installing dependencies. The script uses Playwright with Chromium or an installed Google Chrome. If neither is installed, run `npx playwright install chromium` once. It starts and stops a local Vite server automatically. It uses a fresh browser profile, blocks external requests and uses system fonts. It never downloads AI models.

The check follows homepage links at 1280 × 720, 960 × 600 and 390 × 844 with a coarse pointer, no hover and reduced motion. It covers shared navigation, the missing-page route and each experiment, including the cookie dialog, dice choices, chat management and a clover puzzle with a test partner. New experiment cards are discovered automatically. Add steps to `exercise` in `tests/vr-check.mjs` for controls that appear later.

The project targets at least **48 × 48 CSS pixels** per control, **12 pixels** between targets and **16 pixels** for control text. A clickable checkbox label counts as the target. The check also flags page overflow, blocked centres, missing tab stops and animation running under reduced motion. It reports the window, route, state and offending control. Findings or an incomplete run give a nonzero local exit code. GitHub Actions reports warnings and continues to deployment.

These measurements approximate pointing in a headset browser. For a Quest 2 spot check, resize the browser window, open an experiment from the shortcuts, switch experiments, scroll inside a panel, activate controls with the trigger and return home. Check readability and comfort at your usual viewing distance. Automated checks cannot verify those, every interaction state or device support for WebGPU.

## Publish on GitHub Pages

1. Commit these files and push them to `master` in `henryletton/pages-sandbox`. GitHub Desktop: enter a summary, click **Commit to master**, then **Push origin** (or **Publish branch**).
2. Open [repository Pages settings](https://github.com/henryletton/pages-sandbox/settings/pages).
3. Under **Build and deployment → Source**, choose **GitHub Actions**. The workflow is already included; you do not need to generate another one.
4. Open the [Actions tab](https://github.com/henryletton/pages-sandbox/actions) and select **Deploy to GitHub Pages**. If the initial run failed because Pages was not enabled, rerun it. You can also choose **Run workflow** on `master`.
5. Wait for both `build` and `deploy` to succeed. Follow the URL shown by the deployment. The expected address is **https://henryletton.github.io/pages-sandbox/**.
6. Make a small edit to the page, commit, and push again to see automatic publishing.

If Pages is unavailable, check repository visibility and your GitHub plan: public repositories can use Pages on GitHub Free; private repositories require a supported paid plan. A Pages site may be publicly accessible even when its source repository is private. Publish only content intended for visitors.

This workflow runs game-rule tests and builds pull requests without publishing them. Pushes to `master` test, build, and deploy `dist/` using the lockfile. Keep `dist/` out of Git. If you rename the branch, update both branch triggers and the deploy condition in `.github/workflows/deploy.yml`.

Reference: [Vite's GitHub Pages guide](https://vite.dev/guide/static-deploy#github-pages), [GitHub's publishing settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Where to make changes

| File                                  | Purpose                                                         |
| ------------------------------------- | --------------------------------------------------------------- |
| `src/App.tsx`                         | Experiment registry, home page, shared navigation, hash routing |
| `src/styles.css`                      | Shared typography, navigation, home page, and reusable styles   |
| `src/experiments/`                    | One folder per experiment, with its component and CSS           |
| `src/experiments/cant-stop/engine.ts` | Pure game rules, state transitions, and save validation         |
| `src/experiments/local-chat/`        | Chat UI, model catalogue, download cache, worker, and persistence |
| `tests/cant-stop.test.mjs`            | Game-rule tests using Node’s built-in test runner               |
| `src/main.tsx`                        | React entry point                                               |
| `index.html`                          | Browser title, description, document shell                      |
| `public/`                             | Files copied unchanged into the site                            |
| `vite.config.ts`                      | Build configuration and relative asset paths                    |
| `.github/workflows/deploy.yml`        | Build checks and Pages publishing                               |
| `AGENTS.md`                           | Guidance for future AI agents                                   |

Google Fonts supplies DM Sans and Manrope; system fallbacks work without that external request. No analytics, accounts, backend, or database are configured. React handles interaction in the visitor's browser. GitHub Actions runs the Node.js build; visitors need only a browser.

## Growing the site

To add an experiment, create a folder under `src/experiments/`, add its entry to the registry in `src/App.tsx`, and connect its hash route to its component. Keep CSS selectors specific to the experiment and keep the shared navigation outside any transformations or unusual event handling. `base: './'` supports the repository URL or a custom domain.

Cookie Monster reads a detail only when its popup is accepted. Its localStorage key is `pages-lab:cookie-monster:v1`; “Forget everything” removes that key. No cookie-demo details are sent to a server. Can’t Stop saves independently under `pages-lab:cant-stop:v1`. Confusing UX resets when you leave its page; its reset button also restores its scroll position. Blocked storage shows a warning and leaves the experiments usable in memory.

Can’t Stop uses standard rules, with no jumping or forced-move variants. Game design: Sid Sackson; [rules reference](https://www.yucata.de/en/Rules/CantStop). This is an independent implementation with original interface artwork.

Shared data, secret API calls, online multiplayer, logins, and server tasks require an external service; do not put secrets in frontend code.

## Shape Lab

Open `#/shape-lab` in a WebGL 2 browser. Three.js and the Rapier physics engine load only on this route. Use **Create** or pull a copy from the green ring, then drag it onto the grid or another block. Drag the background to orbit. The block list and adjustment buttons provide alternatives to dragging. Focus the canvas and press Space to cycle blocks, arrow keys to move, Enter to create, R to rotate, T to tip, + or − to resize, Delete to recycle and Z to undo.

**More** includes a prism with 3–12 sides and adjustable depth. Choose wood, rubber, metal or foam, switch between Earth, Moon and zero gravity, and change grid snapping. The workshop limits builds to 48 blocks and keeps 24 undo steps. **Save build** writes one local snapshot in `pages-lab:shape-lab:v1`. The next visit loads that snapshot. Unsaved changes last until navigation or refresh. Leaving XR returns to the same live build.

For a headset, open the HTTPS Pages site in the headset browser. **Enter VR** starts the studio. **Enter passthrough** starts an immersive AR session, where **Room** can hide or show the studio without leaving the session. These buttons depend on browser support. Use trigger or pinch on buttons, grip or pinch to manipulate blocks directly or by ray, and both hands to resize. **Edit** offers one-handed adjustments and retrieval. **Tools** contains saves, sound and haptics. **Diagnostics** reports live session features and rendering statistics.

Adjust the workbench to seated or standing height from **Room**. In passthrough, **Find table** uses hit testing or mapped horizontal planes. Look at the surface and select when the green ring appears. **Surfaces** adds colliders from available room meshes or planes. Enable **Tracking** under Diagnostics to inspect them. Passthrough alone does not supply collision geometry. Keep the physical space clear and avoid leaning on virtual furniture.

**Pin here** requests an anchor on supported headsets. If persistent handles are available, the site keeps one handle under `pages-lab:shape-lab:anchor:v1`. **Load pin** restores the position separately from the blocks. **Unpin** removes it. Room geometry is processed in memory. Session permissions and available hardware determine whether room data, depth occlusion, estimated lighting, hand joints and haptics are available.

`npm test` includes physics, save validation and spatial target checks. `npm run check:vr` also exercises a simulated Quest 2 via IWER in a test-only page. Check comfort, tracking loss, hand and controller switching, audio, haptics, surfaces, pin restoration and frame timing with a physical headset before drawing conclusions about device support.

## So Clover!

Open `#/so-clover` and choose 1–3 compatible models downloaded through Local Chat. The default deal includes one extra card. Set it to zero for a four-card puzzle, or add up to three for a harder game. Every board and extra card draws from the same shuffled pile of 3,312 words. Playing again continues the pile while the experiment is open.

Each partner solves your four clues independently and gives you a fresh board to solve. **Suggest a clue** asks the first selected partner for help with one pair. Click the returned word to use it. Each guess receives a fresh model context containing the published clue and shuffled words. The game uses the model’s word rankings to choose legal card placements and rotations. After scoring, open the clue comparison to see each partner’s final pairs and request an explanation.

## Local Chat

Local Chat uses pinned **WebLLM 0.2.89** in a dedicated worker. The page and its styles are lazy-loaded; the inference worker starts only when a user loads a model. It requires WebGPU on HTTPS or localhost. The default is SmolLM2 360M, with estimated GPU memory of 376 MB (float16) or 580 MB (float32 fallback). Both use a 1,024-token context and replies of up to 256 tokens to reduce memory use. Llama 3.2 1B uses a float32 runtime for broader GPU support; the Qwen 3.5 2B and 4B options require `shader-f16`.

The picker filters models by float16 support and, when the browser reports it, a conservative budget of one quarter of approximate device RAM. Phones and tablets (including iPads using a desktop user agent) are limited to models estimated at 600 MB or less. These are safety policies, not measured available memory: Safari does not expose device RAM, and WebGPU buffer limits do not measure free GPU memory. Even a small model may fail under memory pressure. Unavailable models are hidden by default and cannot be downloaded or loaded; existing cached downloads remain visible for deletion. Saved choices that exceed the policy fall back to the smallest offered model without changing saved messages.

The model manager shows approximate download sizes (220 MB for either SmolLM2 variant, then 720 MB, 1.10 GB, and 2.41 GB). **Download** is the only action that fetches model artifacts from Hugging Face and GitHub. Downloads are cancellable; completed files remain available for an explicit resume or deletion. The cache status checks every required shard, tokenizer, configuration, and runtime library. Loading uses a read-only cache in the worker, so missing files produce an error rather than an automatic download. Unloading releases the worker/model while retaining downloaded files. Delete removes only the selected model's files, including partial downloads.

Messages and preferences use the versioned localStorage key `pages-lab:local-chat:v1`, independently of Cookie Monster and Can’t Stop. Up to 30 conversations can be created, renamed, and deleted. Changes save at one-second intervals and on leaving the page. Storage failures leave the current session usable; an unreadable save is preserved until the user explicitly replaces it. Replies interrupted by navigation or refresh restore as stopped. Browser site-data clearing or cache eviction can remove locally saved data; there is no cloud backup.

Model artifacts use WebLLM's Cache API namespaces `webllm/model`, `webllm/config`, and `webllm/wasm`. Deletion enumerates only the selected model's URLs. Model operations coordinate across tabs using Web Locks where available. Never clear all origin storage to delete a model.

Users may switch models in the same conversation; every assistant message retains its original model label. Each request includes only the fixed internal system prompt and recent conversation turns. The loaded model's tokenizer budgets a 4,096-token context with a 512-token reply allowance and template headroom. Older complete turns are omitted as needed and remain in the saved transcript, with a visible notice. Oversized individual messages produce a recoverable error. Retry replaces the latest assistant reply; Stop retains the partial text. Responses are rendered as plain text, so generated HTML cannot execute. There are no tools, attachments, retrieval, dynamic prompt context, or remote inference calls.

The page itself still needs to load from the site on a new visit; caching model files does not make the entire website an offline app. To change the model catalogue, verify its URLs, file manifest, chat-template overrides, licences, and compiled runtime compatibility against the pinned WebLLM package, then update the size estimates and tests as needed.
