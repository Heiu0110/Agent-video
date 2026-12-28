# Agent-video

- Check the active branch and working tree before editing. Preserve existing work and keep changes within the approved milestone.
- Treat [docs/architecture.md](docs/architecture.md) as the required reference for S01–S07 responsibilities, handoffs, and implementation status. Read it before changing any Skill boundary or shared data contract. Obtain review before changing an agreed boundary or implementing a design-only capability.
- R00.1 delivers the Remotion foundation and demo. Report Skill implementation and QA status only when supported by actual execution evidence.
- Use TypeScript with strict checking. Derive animation from the composition frame so Studio and renders produce the same timing.
- Pin direct dependencies exactly. Keep `remotion` and all direct `@remotion/*` dependencies on the same release. Regenerate `package-lock.json` with npm when dependencies change.
- For Windows setup, use `docs/development.md`. Run typecheck after source changes. Run composition discovery and render the demo after changes to the entry point, timing, rendering configuration, or dependencies.
- Record actual test results and include any errors or checks that could not run.
- Keep local dependencies, caches, rendered output, environment files, and credentials out of Git. Obtain approval before committing or pushing.

## Owner-selected Vietnamese narration

- For local noncommercial video, choose `CUSTOM_VN_F01` (Warm Teacher) for lessons and explanations or `CUSTOM_VN_F02` (Soft Narrator) for storytelling and softer delivery. Owner permits either according to content. Keep one speaker per bilingual cue.
- Load the local package at `runtime/voice/custom-voices/` and select the corresponding Voice Registry ID through the S06 voice plan with NONCOMMERCIAL usage, then hand off via the imported WAV workflow. Verify license before any commercial use. Retain the existing production voice registry.
