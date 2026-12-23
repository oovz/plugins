# Delegation and handoffs

## Assign an outcome

Choose the EAO role by its responsibility. Check the role names, permissions, and controls the host actually provides. A user-selected model may be a requirement. Distinguish the configured model from any execution the host confirms. If a required capability is missing, explain the gap and continue the work that remains feasible.

Give the specialist enough to proceed without reconstructing the whole conversation. A short assignment can cover all of the following.

- **Result.** State the question or deliverable, who will use it, and how to recognize success. Give an investigator the hypothesis and the observations that need explaining. Leave the conclusion open.
- **Authority.** Identify owned files, shared interfaces, concurrent changes, permitted actions, and decisions that must come back to the primary agent. Tool access alone grants no additional authority.
- **Constraints.** Carry forward relevant defaults, support limits, deferred work, and agreed verification. Point to the authoritative sources. Include the decisive excerpt if the specialist may lack access to the conversation, project instructions, or selected skill.
- **Evidence.** Name applicable checks, any shared checks owned elsewhere, and what the next owner needs from the result.

An Engineer can work from a short request like this.

> Fix the CLI's JSON diagnostic to include the input filename. You own the diagnostic and its regression test. Another Engineer owns the loader. If the agreed loader interface lacks information you need, report the gap to me. Run the CLI regression. I'll handle the combined smoke test.

Each specialist runs its own tools and returns results to the primary agent. Keep decisions that affect other owners, peer assignments, and workflow transitions with the primary agent.

## Coordinate concurrent work

Separate work by independently verifiable results. Keep changes together when they depend on the same unresolved decision or write order. Coordinate shared resources even across worktrees. For example, two Engineers can implement separate tickets while taking turns using a database that each test suite resets.

When a result changes a prerequisite, tell the affected owners promptly. Continue closely related work with the same owner if its evidence remains useful and the host supports follow-ups. Use a fresh context for independent judgment or when prior assumptions would mislead. If a specialist can't be resumed, pass the relevant findings and pending work to the next owner.

If a request withdraws work, redirect or stop the affected assignment and its dependents. A cancellation request can arrive after a write. Confirm that the previous writer has stopped before handing over shared files. Inspect changes already present, separate withdrawn edits from work still needed, and preserve unrelated changes. Evaluate late results against the current request.

## Share evidence

Share a running check and its result with the owners who need it. Keep lengthy output in an authorized location when it helps diagnosis. Return the decisive excerpts, source or artifact locations, and actual terminal status. Protect secrets. Use completion-aware waits and confirm that the underlying command finished.

A result is reusable when it covers the behavior, inputs, candidate, and environment relevant to the decision. A change in an unrelated module may leave a focused regression valid while invalidating a combined smoke test. Repeat only the checks affected by that change, outstanding questions, or an explicit requirement.

For independent review, provide the accepted behavior, limits, and stable candidate. Let the Verifier derive its own checks. An existing independent assessment can satisfy the same requirement if it covers the intended scope and version.
