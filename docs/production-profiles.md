# Production profiles

Set `productionBrief.productionProfile` to EDUCATION_MOTION, ANIMATED_EXPLAINER_2D or QUIZ_MOTION in SPP-1.0. Set `sceneProductionDirection.profiles` to a map from scene keys to explicit overrides. The Coordinator reports a suggested primary profile from a plain script when no type is supplied. Master checks the suggestion against intent and builds the native recipes within the shared S01–S07 graph. Explicit creative metadata is part of the existing Director authorization payload.

| Profile | Recipe responsibility | Current evidence |
| --- | --- | --- |
| EDUCATION_MOTION | Explain ideas with readable typography and measured reveal cues. Use art when it adds meaning. | Native V1 production and V2 visual fixture. Updated voice and complete V2 playback pending. |
| ANIMATED_EXPLAINER_2D | Author separate world layers and subject tracks with camera continuity and observable actions or state changes. | S03/S04 primitives exist. New multi-subject benchmark and character rigging remain unverified. |
| QUIZ_MOTION | Map QUESTION, THINKING, REVEAL, optional EXPLANATION and NEXT to authored cue ranges. Default to four choices for standalone quizzes and 3–4 seconds of thinking for short questions. | B03 embedded three-choice visual fixture. Standalone two-to-four choice automation and final production verification pending. |

For teacher narration containing embedded English phrases, assign the whole approved unit to the teacher's preset and omit synthesisSpans. English demonstrations and character dialogue retain their own speaker identities. A language tag alone does not authorize a change of speaker. VN_F02 is the pinned Ngọc Huyền preset. Voice comparison and technical metrics support review, with human listening still required for pronunciation and pacing.
