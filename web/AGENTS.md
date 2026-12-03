<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## UI components

Add shared controls from the official Radix-based shadcn/ui registry. Toast uses the official Base UI registry component. From the repository root, run `npx shadcn@latest add <component> --cwd web --dry-run` to review changes before installing. Import controls from `@/components/ui` and use the existing `cn` helper from `@/lib/utils`. Keep the generated component styles and use built-in variants, sizes, and the neutral theme tokens. Apply layout utilities at the call site. Review diffs before replacing existing controls.

## Code writing

When writing code use `../.agent-work/clean-code-principles.md` as a reference for maintaining readability, consistency, and best practices.

For UI components use shadcn/ui as the primary source, adhering to the project's theme and styling conventions.
Don't write custom UI components that duplicate functionality already provided by shadcn/ui unless absolutely necessary.

Do not introduce new dependencies or libraries without clear approval from the project maintainers.
