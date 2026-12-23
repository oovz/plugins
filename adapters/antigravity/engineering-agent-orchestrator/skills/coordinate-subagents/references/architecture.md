# Shared software design decisions

The primary agent settles decisions that affect several owners. Start from the accepted behavior, the consumers that depend on it, and what each owner needs to know before proceeding.

## Decide what must be shared

Trace the affected path through the actual system. Investigate whichever questions could change the decision.

- Which callers, interfaces, schemas, or protocols must remain compatible? Who owns each side of the interface?
- Where does untrusted input enter? Which access controls and data invariants must hold?
- What happens when operations overlap, fail partway, or repeat? Check ordering, cleanup, recovery, and any accepted failure behavior.
- Which deployment order, migration, rollback, or resource limits constrain the change? Give temporary compatibility code a removal condition.
- What observable result would establish that the components work together?

Check factual premises against project evidence. For an open choice, compare feasible designs on the same requirements and recommend the simplest one that meets them. For a decision outside your authority, explain the consequence and ask the decision owner. Continue work independent of that choice.

## When dependent work can start

The affected owners can proceed when they agree on observable behavior, interfaces, failure handling, and how to check the result. Leave local implementation choices with them.

For example, an exporter and a viewer can proceed independently once both accept the same format, version rules, and sample output. Keep format changes coordinated until a file produced by the exporter can be opened by the viewer.

Document a decision when requested or needed by its consumers. Use the project's established format. Revisit it if requirements change, evidence invalidates an assumption, or commitments conflict.
