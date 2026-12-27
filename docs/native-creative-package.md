# Native-first Creative Package · R11.4b

## Authoring contract

Use SPP-1.0, DIRECTOR and the existing `DIRECTOR-SCOPE-1.0` file. Select one supported profile through `productionBrief.productionProfile`. Supply creative direction in `sceneProductionDirection`. The Canonical Script remains in `canonicalScript`. The complete existing native recipe set remains in `scope.recipes` with S02, S03, S04, S05 DRAFT, S06 PROVISIONAL and S07. The Coordinator derives S05 FROZEN and S06 FINAL as before. Neither the direction nor the manifest holds a second executable recipe.

The optional `sourceNotes.nativeCreativePackage` object opts in. Example excerpt:

```json
{
  "version": "NATIVE-CREATIVE-1.0",
  "revision": 1,
  "scriptSha256": "<SHA-256 of exact canonicalScript UTF-8>",
  "timing": "MEASURED_BINDINGS",
  "limitations": ["Role-specific font selection is outside the current scope."],
  "components": [
    {
      "id": "guide",
      "kind": "CHARACTER",
      "owner": "s03",
      "shot": "opening-shot",
      "key": "guide-layer",
      "variant": "base",
      "dependencies": []
    },
    {
      "id": "guide-gesture",
      "kind": "MOTION",
      "owner": "s04",
      "shot": "opening-shot",
      "key": "guide-layer",
      "dependencies": ["guide"]
    }
  ]
}
```

List required components only. Optional decoration can remain in the native recipe without a required ID. IDs and native keys are stable within the package. Create unique IDs for repeated requirements in different shots. Dependencies must name components in the same shot and form an acyclic graph.

| Kind | Owner and exact target |
|---|---|
| CHARACTER, BACKGROUND, PROP, ILLUSTRATION | S03 layer key, variant key, S02 shot requirement and the S03 state use for that shot |
| STATE | S03 visual state key and shot |
| MOTION | S04 layer track in that shot, with a pose change and an explicit dependency on its S03 layer. Use this for object visibility/reveal driven by layer tracks. |
| TYPOGRAPHY | S07 typography cue ID |
| LAYOUT | S07 cue ID with explicit placement |
| REVEAL | S07 typography cue ID with authored motion |

The Coordinator fingerprints the canonical creative content with the manifest, exact recipe scope and derived package checksum. The package carries digests of the script, direction, recipes, bounded scope and production context outside source notes. Preview media evidence is a separate input to later review. Asset file pins in the recipes are checked through existing path and checksum validation when the request executes.

## Handoff and lifecycle

1. Master runs `production:run -- plan <run-id> <spp.json> --policy=DIRECTOR --scope=<scope.json>`. A valid manifest yields a package checksum and the scoped Creative Review fingerprint. Leaving the manifest absent preserves the legacy fingerprint and behavior.
2. S02 exports every required shot. S03 must export the identified state, layer and variant. S04 must export its exact authored track and carry the bound variant. S05 DRAFT and FROZEN must retain every required shot. The Coordinator checks these conditions on fresh and reused artifacts. Native checkpoint, artifact digest and file checks still apply.
3. S06 uses the existing Early Voice, alignment and PROVISIONAL/FINAL flow. Before S07, required typography cues resolve within the declared shot in the FROZEN map. Current support expects the cue to fit a single clip for that shot. The native typography resolver and renderer retain their usual validations.
4. Technical validation evidence stays separate from human creative and playback reviews. PFR reports the package revision and checksum, handoff validation scope and rendered parity `NOT_RUN`. R11.4b supplies no rendered parity receipt.

`FIXED` forbids Early Voice substitutions in the recipe. `MEASURED_BINDINGS` requires an Early Voice plan and admits typed bindings only for timing fields or specific segment/WAV references. Absolute resolved timing is outside the component identity. The approved recipe still pins the exact binding definitions, source paths, pause settings and placement. Native timing and alignment limits remain in force. A changed recipe or manifest changes authorization; independently, the existing per-task request/dependency fingerprint drives cache reuse. Presence validation runs again on reuse. This preserves unrelated stage caches when designs change downstream.

## Scope boundaries

The model verifies declared identities and selected exports, with existing validators responsible for the remaining contracts. It does not infer which elements are creatively required or certify that undeclared elements are visible. It does not enforce byte equality between a preview and final MP4. No new approval gate, renderer mode, Skill boundary or S02–S07 schema was introduced.

## Native preview and Creative Authorization · R11.4c

Use the same scope for both commands. Select contiguous full shots. The receipt lists the required component inventory within the selected shots. The complete production recipe, including unrendered shots, remains bound by the authorization.

```powershell
npm.cmd run production:run -- preview run-id output/script.spp.json --policy=DIRECTOR --scope=output/scope.json --preview-shots=opening-shot
npm.cmd run production:run -- plan run-id output/script.spp.json --policy=DIRECTOR --scope=output/scope.json --preview-receipt=native-creative-preview/<key>/receipt.json
npm.cmd run production:run -- run run-id output/script.spp.json output/requests.json output/authorization.json --policy=DIRECTOR --scope=output/scope.json --preview-receipt=native-creative-preview/<key>/receipt.json
```

The preview command compiles drafts in memory using native S01–S05 builders, the S06 planner/caption formatter and the S07 typography resolver. It resolves references for the full native graph before limiting the emitted frame range. It uses the same EditorialPreview entry and picture flags as S07. The native picture preview is muted and does not create a WAV or claim mixed or perceptual audio review. For measured pre-approval timing, the scope must already provide complete checksum-pinned 48 kHz reviewed whole-unit WAVs. Missing or split narration dependencies block preview. The production Early Voice workflow is unchanged. This implementation accepts one contiguous shot range per receipt.

The receipt binds run ID, package checksum and revision, recipes, renderer and compiler source digests, full asset byte inventory, selected shot keys and frame windows, required component IDs, semantic event ordering, render-props digest, MP4 digest and decode QA. Stable scene/shot/layer/cue keys come from the native recipes. Runtime executor UUIDs remain execution-specific. A receipt-only plan produces the same creative fingerprint as the preview command. Unmanifested legacy runs retain their original fingerprints and approval protocol.

The opt-in Creative Authorization requires the receipt. The Coordinator reopens and checks it before execution, including on a run with a checkpoint. Package changes invalidate the authorization. At S03, compare the approved preview SVG inventory with the native production export. At S07, compare the order of required cue starts and authored pose-change markers after resolving the FROZEN map and actual typography. Retiming may move the markers without changing their order, ties or shot containment. An order change blocks the current approval and requires review. Runtime file pins and technical QA remain in force.

No rendered parity claim follows from these structural guards. R11.4d will compare rendered outputs at semantic anchors and detect visual fallback or loss. R11.4e will recover B05 separately. Deferred capability gaps are role-specific font selection, dynamic inline grouping, arbitrary substring highlighting and native SVG pattern import.
