<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Styling

Style new or changed components with Tailwind utilities in their markup, using the palette (`bg-surface`, `text-muted`, `border-border`, …), radii and breakpoints (`max-phone:`, `max-tablet:`, `max-laptop:`) defined by `@theme` in `src/app/globals.css`. Do not add rules to `src/styles/`: those files hold the existing rules, one file per feature (shell, controls, panels, running, overview, daily, system, status banner) in the `base` and `components` layers, so utilities always win over them. Within a layer a later file wins ties, so keep the import order in `globals.css`. The viewport breakpoints size only the shell (sidebar, workspace and `main`'s padding). Layouts inside `main` respond to its width with container queries on the container named `main`, since the collapsible sidebar decouples it from the viewport: use the `--container-*` widths (`@max-phone/main:`, `@max-two-col/main:`, `@max-laptop/main:`, `@wide/main:`), which are `main`'s widths at the old viewport breakpoints, except `two-col`, which sits above the widths `main` jumps between at the tablet breakpoint so that it switches only once. Keep the semantic class names that Playwright specs locate, and prefer role-based locators in new specs.
