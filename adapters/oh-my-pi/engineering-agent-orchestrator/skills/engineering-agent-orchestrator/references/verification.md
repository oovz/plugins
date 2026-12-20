# Verification and repair

Select verification from the accepted outcome and consequences of failure. The implementation owner runs immediate checks. The main agent reviews the final diff, integrates changes, and decides completion.

## Pin the complete candidate

For a change review, establish the requested scope and keep the candidate stable. A design review can use a specific proposal or specification. For a Git review, resolve the relevant refs once. Recording the comparison baseline does not require a baseline test run.

| Requested scope | What to inspect |
|---|---|
| Committed range | The two pinned endpoints. Use the merge base only when the requested comparison calls for it. |
| Staged changes | The index against the agreed baseline. Distinguish tests of the working tree from tests of the index. |
| Current implementation | The final working tree against the agreed starting revision, including intended untracked files. Use the initial status and diff to separate pre-existing edits. |

For a working-tree review, the following commands cover common gaps. Substitute the pinned baseline and relevant paths. Reuse available evidence.

```sh
git status --short
git diff --binary <baseline-sha> -- <included-paths>
git ls-files --others --exclude-standard -- <included-paths>
```

Inspect the contents of intended new files. Account for relevant ignored artifacts, binaries, and submodule changes. If staged and unstaged versions differ, use `git diff --cached <baseline-sha>` and `git diff` to distinguish them. The working-tree comparison already includes the net tracked change. An empty committed diff can still leave an entire implementation to review.

Pause writes to the candidate or review an isolated snapshot. Identify included changes and exclusions when other work overlaps. Resolve material uncertainty about the review scope before issuing a verdict. If the candidate changes, check which findings and results still apply.

## Independent verification

Give the Verifier the agreed behavior, relevant support limits, policies, candidate identity, and observed checks. Use a separate context and let it derive its own checks. A different model is optional. Report a missing independent context as a limitation.

Match the assessment to the assignment.

- **Acceptance** checks observable behavior and consequential failure paths.
- **Review** looks for reachable defects and evaluates test quality.
- **Design challenge** tests an important assumption before committing to a consequential choice.
- **Closure** rechecks named findings and the effects of the repair.

The Verifier runs authorized checks while leaving the candidate and tests unchanged. It returns all findings, including test gaps, to the primary agent. Count a selected workflow's independent review when it covers the same candidate and criteria.

## Disposition findings

Preserve the original assessment and each requested review criterion. The primary agent records its decision separately.

| Finding | Treatment |
|---|---|
| Defect | Establish the violated requirement or invariant, reachable condition or relevant boundary, evidence, and consequence. Resolve material in-scope defects or obtain the decision owner's explicit acceptance. |
| Accepted limitation | Reference the actual prior decision or support boundary. Reopen it when materially new evidence changes the decision. |
| Optional improvement | Explain the benefit and keep it outside completion requirements unless scope is deliberately expanded. |
| Unresolved question | Identify the smallest useful investigation and whether its answer is necessary for acceptance or authority. |

A clean review is a valid outcome. Accepted limitations require an established decision; inventing acceptance cannot close a newly discovered defect. Ordinary uncertainty about undiscovered defects permits completion after the accepted outcome and required evidence are established.

## Code and test quality

Assess the implementation's responsibilities, interfaces, and reuse of existing code against the accepted scope. Apply [engineering](engineering.md) when assessing validation. Check both missing evidence and unnecessary new tests.

- Identify changed behavior or material failure paths that existing checks do not cover.
- Ask which plausible broken implementation each new test would reject. Challenge assertions that would still pass that implementation, expected results copied from production logic, and mocks that replace the claimed behavior.
- Check whether new cases add a distinct failure signal or improve diagnosis or reliability. Adequate existing coverage can be reused.
- Reject tests that merely preserve documentation wording, incidental formatting, or copied settings. Exercise configuration through its supported consumer. Exact assertions need an independently established machine contract; the current text alone is insufficient.

The primary agent sends required fixes and their practical consequences to the implementation owner. Keep remediation within the assigned scope. A weak existing test does not authorize broad suite cleanup or removal of reference contracts.

## Failure and repair

Determine whether a failure comes from the implementation, test, environment, or an unresolved contract. Establish a causal hypothesis and the smallest decisive reproduction or diagnostic check. The implementation owner repairs within scope and reruns that check plus affected broader validation.

Compare each attempt with previous evidence. A narrowed causal chain, rejected hypothesis, changed reproduction, or newly passing requirement is progress. When attempts repeat without progress, stop varying the same fix and reassess the model or design. Use a fresh investigation when it can resolve uncertainty. Set explicit limits for costly or risky experiments. Continue useful, authorized diagnosis while new evidence supports the next attempt.

Keep valid tests intact. Changes to accepted behavior, support, destructive actions, or risk require the appropriate decision owner. Resolve findings with observed evidence; an explicitly accepted risk is reported as accepted, not fixed.

## Completion evidence

For each material claim, distinguish checks you ran from applicable results you reused and evidence still missing. Confirm the intended tests ran and the underlying command completed. A wrapper can exit successfully while a nested job is still running.

Apply [deliverable-specific checks](engineering.md#evidence-by-deliverable) to the integrated result. When a [selected workflow](workflow-composition.md#preserve-gates-and-authority) requires additional gates, account for them explicitly. Report the exact checks, terminal results, and remaining gaps. Distinguish local validation, agent behavior, native host execution, and release acceptance.
