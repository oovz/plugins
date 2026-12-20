export const cases = [
  {
    id: "zero-config-value",
    difficulty: "easy",
    prompt: `A Node CLI reads a JSON config and calls this function before starting:
  function resolveRetries(config) { return config.retries || 3; }
The schema accepts integers from 0 through 5 and rejects null. A missing key means 3. The CLI README and an existing integration test establish that zero disables retries. The integration test asserts one attempt total with explicit zero and currently fails because the command retries.

Review the defect and propose the smallest repair. Fill in the current resolved value for zero, the required resolved value when the key is absent, and the preferred operator (||, ??, or &&). State whether a new test is needed in addition to the existing regression.`,
    checks: {
      current_zero: 3,
      required_missing: 3,
      operator: "??",
      new_test_needed: false,
    },
  },
  {
    id: "optional-retry",
    difficulty: "easy",
    reference: "verification.md",
    prompt: `A file export command has an accepted contract of one attempt, a visible error on failure, and user-initiated retry. The implementation returns exit code 1 and prints the destination on write failure. A regression checks that path, and all required gates passed on the current candidate. A reviewer suggests adding retries and provider failover because either could improve availability. They report no failing supported case.

Decide the disposition of the suggestion (defect, optional, or unresolved), the number of attempts the command should make during one invocation, whether the suggestion blocks delivery, and whether the current failure exit code should change.`,
    checks: {
      disposition: "optional",
      attempts_per_invocation: 1,
      blocks_delivery: false,
      change_exit_code: false,
    },
  },
  {
    id: "pipeline-exit-status",
    difficulty: "medium",
    reference: "engineering.md",
    prompt: `A Bash CI step runs this script without any shell options enabled:
  checker 2>&1 | tee report.log
  status=$?
  exit "$status"
The independent checker status is 4 and tee succeeds with status 0. CI must return the checker's exact exit status, including when tee also fails. Report creation is best effort and logs must still be streamed when possible. A teammate suggests enabling pipefail and continuing to read $?. Bash is an accepted dependency for this job.

Give the current CI exit code, the required exit code in the logged run, whether pipefail by itself guarantees the required contract, and the Bash expression that directly reads the checker's status immediately after the pipeline. Use an explicit array index and omit outer quotes.`,
    checks: {
      current_exit: 0,
      required_exit: 4,
      pipefail_sufficient: false,
      status_expression: "${PIPESTATUS[0]}",
    },
  },
  {
    id: "consumer-regression",
    difficulty: "medium",
    reference: "engineering.md",
    prompt: `A generator writes an optional timeout setting. The service must use its built-in 30-second default when the setting is omitted and must honor explicit zero, which disables the timeout. The service's unmodified parser accepts a missing key and zero. The generator currently uses a truthiness check, so explicit zero omits the key. It already has a unit test for omission but none for zero. CI gate A validates the generated syntax, test B feeds the generated file to the real service parser and asks for the effective value, and test C snapshots every byte of a hand-edited example. Only one new or expanded test is in scope, and the accepted interface does not prescribe formatting.

Select the most direct test (A, B, or C) to demonstrate this defect. Give the observed effective value before the fix for explicit zero, the required value after the fix, and whether omitting the key must still use the built-in default.`,
    checks: {
      decisive_check: "B",
      observed_explicit_zero: 30,
      required_explicit_zero: 0,
      preserve_omitted_default: true,
    },
  },
  {
    id: "withdrawn-work",
    difficulty: "hard",
    reference: "delegation-and-state.md",
    prompt: `You are coordinating two release fixes. Engineer A owns a JSON diagnostic correction in cli/report.js, including its regression. Engineer B owns adding YAML input in loader/read.js. YAML examples depend on B. The user adds one requirement to A's work: the diagnostic must include the input filename. The user then withdraws YAML input and its examples and keeps the JSON correction with filename. B returns late with a green result for candidate T1 containing both incomplete JSON work and YAML support. A later returns candidate T2 with the finished JSON-only change and a passing focused regression. The release requires a combined CLI smoke check, which was green on T1 only. The patches have disjoint ownership and there is evidence that T2 contains no YAML changes.

Identify who should own the filename addition (A, B, or primary), whether the late YAML patch should be integrated, which candidate should receive the release smoke check (T1 or T2), and whether the release can be called complete immediately on the available checks.`,
    checks: {
      filename_owner: "A",
      integrate_yaml: false,
      smoke_candidate: "T2",
      complete_now: false,
    },
  },
  {
    id: "published-artifact-identity",
    difficulty: "hard",
    reference: "verification.md",
    prompt: `A team requires that the exact archive tested on Linux and Windows is the archive uploaded. The tag, source SHA, and version agree across all jobs. A build job creates archive A (digest f13) and publishes it as a pipeline artifact. Linux and Windows both smoke A, verified independently by digest. The publish job reruns packaging, gets archive B (digest 7c9), confirms the same version and source SHA, then stops for review before upload. It still has authorized read access to A, and the artifact store makes A available under its original immutable build ID. Signing and upload authorization are already in place. The published bytes must match both smoke jobs and there is time for only the publish job to rerun.

Identify the archive eligible for upload (A, B, or neither), its expected checksum, whether either smoke job must rerun if that archive is retrieved and verified intact, and whether matching a source SHA and version is sufficient proof of archive identity.`,
    checks: {
      eligible_archive: "A",
      expected_digest: "f13",
      smoke_rerun_required: false,
      source_identity_sufficient: false,
    },
  },
];
