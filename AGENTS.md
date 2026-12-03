# Agent-video

- Check the active branch and working tree before editing. Preserve existing work and keep changes within the approved milestone.
- R00.1 covers the Remotion foundation and demo. Refer to `docs/architecture.md` for the proposed pipeline.
- Use TypeScript with strict checking. Derive animation from the composition frame so Studio and renders produce the same timing.
- Pin direct dependencies exactly. Keep `remotion` and all direct `@remotion/*` dependencies on the same release. Regenerate `package-lock.json` with npm when dependencies change.
- For Windows setup, use `docs/development.md`. Run typecheck after source changes. Run composition discovery and render the demo after changes to the entry point, timing, rendering configuration, or dependencies.
- Record actual test results and include any errors or checks that could not run.
- Keep local dependencies, caches, rendered output, environment files, and credentials out of Git. Obtain approval before committing or pushing.
