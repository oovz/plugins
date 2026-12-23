# Implementation and evidence

Keep the deliverable and immediate checks with one owner. Inspect affected consumers, tests, repository guidance, and current edits. Preserve a viable supplied plan. Escalate changes to shared interfaces, support, dependencies, ownership, or risk to the primary agent.

## Scope and design

Preserve declared support and intentional limitations. Remove obsolete paths when the agreed contract allows it. Keep cleanup within the requested scope.

Add abstractions, configuration options, retries, fallbacks, compatibility paths, defaults, extra validation, or extension points for an accepted requirement, a failure reachable through supported use, or a relevant trust or data-integrity boundary. For additional failure handling, identify the usage path and why existing failure behavior is inadequate. An explicit error is sufficient when it satisfies the required behavior. Rely on established validation, types, and invariants within their boundaries unless evidence shows a bypass or invalid assumption.

Check existing code and dependencies for a suitable implementation before adding a package or duplicating functionality.

An authorized breaking change can use a temporary adapter while callers migrate. State when to remove it, such as after all supported callers switch and integration checks pass. Judge behavior at agreed integration and delivery checkpoints. Intermediate failing tests can be part of the implementation loop.

Preserve required external-input validation, authorization, resource bounds and cleanup, concurrency and data invariants, rollback, and explicit error propagation. Avoid hiding defects with catch-and-continue behavior, silent defaults, unexplained sleeps, or fixture-specific output transformations.

## Evidence by deliverable

Choose evidence that can establish the requested outcome.

| Deliverable | Evidence to consider |
|---|---|
| Runtime code | Supported behavior, meaningful regressions, component boundaries, and required repository checks. |
| Configuration | Consumer behavior under relevant combinations of precedence, defaults, and invalid inputs. |
| Assets | Load the asset through its intended consumer. Inspect the rendered or played result when appearance or sound is part of acceptance. |
| Packaging or generated artifacts | Installation, imports, execution, or an independently specified artifact contract. |
| CI | Workflow validation, relevant triggers and conditions, invoked commands, and permitted job execution where needed. |
| Deployment | Target and plan validation, authorized rollout evidence, smoke checks, and required recovery behavior. |
| Design or specification | Consistency with accepted scenarios, constraints, interfaces, and tradeoffs. Targeted experiments for material uncertainty. |
| Documentation | Accuracy, useful examples, working references, and existing mechanical checks. |

Scope the claim to the evidence. Configuration checks establish which settings are valid. Runtime checks establish which ones took effect. A deployment plan can be ready while rollout is still pending.

## Focused tests and required gates

Before adding a test, identify the accepted behavior or credible failure it protects, the gap in existing coverage, and a plausible incorrect implementation it would detect. These are working decisions; a small task needs no separate testing-plan artifact. Reuse adequate checks. Add cases for distinct behavior, boundaries, or failure modes, or when they materially improve diagnosis or reliability.

For defects, establish intended behavior and use or add a decisive regression that fails for the relevant reason when feasible. An existing failing test may already supply it. Implement the root-cause fix and run that regression plus affected checks. Record when reproduction is unavailable.

Exercise stable interfaces with expectations derived independently from accepted requirements. Keep tests deterministic and their failure signals useful. Do not copy production logic into expected results or mock away the behavior the test claims to establish. Use the lowest effective layer, adding integration or end-to-end checks for real boundaries that smaller checks cannot establish.

Check configuration through its consumer. For example, give a service conflicting timeout values in the environment and the project file, then inspect the timeout it uses. Review human-authored guidance for meaning and accuracy. Use existing parsers and validators for mechanical requirements.

Reserve exact wording, layout, or byte assertions for an independently specified contract such as a parser, protocol, serialized format, generated artifact, or program output. Copying the current text or default into a test cannot establish the intended behavior. Preserve valid tests and reference contracts.

## Decide whether another check is needed

Run a baseline for a required comparison, a specific diagnosis, or an explicit gate. Reuse checks that cover the relevant inputs and candidate. Wait for shared checks already in progress. Confirm that the command completed and exercised the intended behavior. Investigate skipped or empty runs when they leave a coverage gap.

Keep applicable project and selected-workflow checks even if the existing tests suffice. When another procedure applies, see [workflow composition](workflow-composition.md#preserve-gates-and-authority). Stop once the requested outcome and required checks are established. Recheck affected behavior after relevant edits, failures, or new evidence.

## Documentation and communication

Explain behavior, decisions, and required actions to the intended reader. Include warnings and qualifications that change what the reader should decide or do. Keep internal coordination instructions in agent guidance.

Report the deliverable, decisive checks and results, and material limitations. For a repair, include what failed and what established the fix. Distinguish checks you ran from evidence supplied by others and checks still pending.
