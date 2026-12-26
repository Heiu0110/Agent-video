# Creative design workflow · R11.2

Use this workflow in gen-video for Education Motion, Quiz Motion, Animated Explainer 2D, Knowledge Shorts, News Explainer, Fairy Tale and Animated Storytelling. Fit the direction to the work. Preserve approved script, rights and timing. A script alone is sufficient to propose a direction. Mark inferred audience, intent and tone so the reviewer can evaluate them.

## S02 · Creative Brief

Record these fields before authoring assets.

| Field | Required evidence |
|---|---|
| Intent, audience, communication objective and emotion | State what the audience should understand, feel or do. Cite script beats or supplied production constraints. |
| Profile, concept, art direction and visual language | State why the choices fit this content and audience. Treat a profile as a workflow choice. |
| References if available | Record file or link, rights where relevant, and the principle to apply. Form a direction from the content when no reference is provided. |
| Scene composition, rhythm and storyboard | Per beat, record the focal subject, viewing order, negative space and reading or motion holds. Use the existing S02 composition, framing, camera and pacing fields. |

## S03 · Visual Design Plan

Reference the Creative Brief with a file locator and SHA-256. Link the plan to exact storyboard shot keys. Distinguish the following decisions.

- **Graphic design:** Define primary and secondary focal points, typography role hierarchy, palette, grid, alignment, spacing and negative space. Choose supported font pins and weight roles per video or series. Record any mismatch between a desired weight and the available face.
- **Semantic illustration:** Explain what the viewer should recognize and why the asset communicates it. Keep semantic and decorative elements separate.
- **Background:** Identify how tone, texture or layered shapes support the scene and leave a quiet text region.
- **Components:** Specify border, shadow, corner radius, padding and alignment where relevant. Use open typography or an authored vector shell when it fits the intent. Use a card when grouping adds meaning.
- **Composition:** Define foreground, midground and background, overlap rules, safe areas, mobile reading size, and what carries visual continuity. Use existing S03 geometry, typed placement and native Typography options.
- **Capability gap:** Record the desired result, the existing contract or renderer limit, its effect and the closest supported treatment. A gap is evidence for later engineering review.

## S04 · Motion Design

Pin the Visual Design Plan and map motion to native layer keys and states. For each essential beat, record purpose, cue type, anchor, motion sequence, easing, hold, and frames to check. Use meaningful changes in position, reveal, scale, orientation, layer order or lighting where supported. Combine existing primitives when a single preset cannot express the beat. Tie spoken motion to measured segment timing where available and label estimate or silent authored timing explicitly.

- Quiz uses Question → Options → Animated countdown → Reveal → Confirmation → Next. Keep answer art, highlight and sound outside the thinking window.
- Explainer prioritizes readable cause and effect, state changes, spatial continuity and relevant environmental behavior.
- Storytelling prioritizes consistent characters, spatial relationships and emotional transitions. News and knowledge shorts prioritize evidence, pacing and reading windows. Education emphasizes teachable units and exact display text.

## Master · Visual Self-Critique before presenting Creative Review

1. Render representative frames from native composition inputs. Cover the opening, focal beat and a difficult frame such as a dense caption or critical cut. Use a short motion excerpt only when stills cannot explain the movement.
2. Open and observe the rendered pixels. Inspect at target size and a mobile-sized representation. SVG, JSON, bounds and QA receipts are technical evidence.
3. Compare the frames to the Creative Brief. Cover hierarchy, type, color, background, component finish, composition, spacing, semantic accuracy, mobile readability and overall coherence. Record findings by **frame or timecode, region, observation, impact, owner and decision**. Distinguish observations from interpretations.
4. Apply at most one targeted refinement by default. Preserve the initial evidence. Record the exact change, rerender only affected representative frames and check the same region again. Report any remaining issue. If the rendered images cannot be viewed, record `NOT_RUN` with the blocker and surface the limitation at the review gate.
5. Stop before human approval. Record observation and remaining gaps. Technical QA, internal creative critique and Human Creative Approval are distinct. Keep DIRECTOR and S07 approval semantics.

## Evidence handoff using the existing native contract

Keep Creative Brief, Visual Design Plan, Motion Design and Self-Critique in the Creative Review Package. Link each artifact with an output-relative locator and SHA-256 in an optional `sourceNotes.visualDesignEvidence` object within SPP-1.0. This uses the existing metadata object. The native Creative Package fingerprint includes that metadata and the existing scoped recipes. Master verifies every locator and digest before presenting or resuming the package. The native runtime does not independently open these optional evidence files or enforce the internal critique in this release.

Keep the Canonical Script exact. S02 uses current storyboard fields, S03 uses current design fields, and S04 uses current motion plan fields. Keep artifact paths out of the script. Any new or changed evidence pin changes the creative fingerprint. Existing scopes and historical fingerprints retain their original meaning.

Minimal critique record:

| Frame | Region | Observation | Impact | Owner | Decision | Verification |
|---|---|---|---|---|---|---|
| Exact frame and attached image | Named zone or bbox | Visible, specific property | Reading, semantics or aesthetics | S02, S03 or S04 | Keep, refine or leave pending | Exact after frame, limitation or NOT_RUN |

## R11.3 · Creative quality through editorial

Use the S02–S04 plans to connect each scene's focal point, semantic illustration, character choices and motion to its intended audience takeaway. S05 checks how that takeaway survives the edit. Compare reading time, narration, purposeful holds, focal point changes and clarity across cuts. Preserve the approved source mapping and timing authority.

In the self-critique, also ask what draws the eye first, whether the sequence sustains interest, what a viewer can understand without explanation, and where the finish feels generic or inconsistent. Use a motion excerpt when acting, pacing or a reveal is the issue. Mark the check `NOT_RUN` when viewing is unavailable. Record S05 as the owner for editorial issues and route illustration or acting issues back to the responsible Skill. Keep internal observations separate from technical results and human decisions.

## B05 · Intake for a production run

Start from the supplied script or SPP-1.0 in a separate run. Infer audience and tone where reasonable and label those assumptions for review. Choose a production profile and art direction from the story, preflight the authorized runtimes and assets, and prepare one Creative Review Package with representative visual evidence. In DIRECTOR mode, present the scoped fingerprint for creative authorization, then retain the final human playback gate. Reuse verified dependencies and cache through the existing contract.
