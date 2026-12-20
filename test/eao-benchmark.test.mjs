import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildPlan, runBenchmark } from "../benchmarks/eao/run.mjs";

const variants = [
  { id: "no-skill", files: {} },
  ...["latest", "0.14.4", "0.13.0", "0.12.2"].map((id) => ({
    id, files: { "SKILL.md": `workflow ${id}`, "references/engineering.md": `engineering ${id}` },
  })),
];

function resultsDirectory(t) {
  const directory = mkdtempSync(join(tmpdir(), "eao-benchmark-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function readTrials(directory) {
  return readFileSync(join(directory, "trials.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
}

test("each matched block runs every variant with the same question and assessment schema", () => {
  const plan = buildPlan("small", 2, variants);
  assert.equal(plan.order.length, 120);
  assert.deepEqual(new Set(plan.requests.map(({ body }) => body.reasoning.effort)), new Set(["low", "medium"]));
  for (let offset = 0; offset < plan.order.length; offset += variants.length) {
    const requests = plan.order.slice(offset, offset + variants.length).map((trial) => plan.requests[trial.request]);
    assert.deepEqual(new Set(requests.map(({ variant }) => variant)), new Set(variants.map(({ id }) => id)));
    assert.equal(new Set(requests.map(({ body }) => body.input)).size, 1);
    assert.equal(new Set(requests.map(({ body }) => JSON.stringify(body.text))).size, 1);
    assert.equal(new Set(requests.map(({ body }) => body.reasoning.effort)).size, 1);
  }
  const requests = plan.requests.filter(({ case: id, body }) => id === "consumer-regression" && body.reasoning.effort === "low");
  assert.doesNotMatch(requests[0].body.instructions, /workflow|references/);
  assert.match(requests[2].body.instructions, /workflow 0\.14\.4[\s\S]*engineering 0\.14\.4/);
  assert.notEqual(plan.order[0].request, plan.order[60].request);
});

test("Responses trials record checkpoint credit, cached pricing, and incomplete or refused answers", async (t) => {
  const directory = resultsDirectory(t);
  const plan = buildPlan("smoke", 1, variants);
  const answer = { ...plan.cases[0].checks, explanation: "Use the service parser to test effective behavior." };
  const results = [
    { text: JSON.stringify(answer) },
    { text: JSON.stringify({ ...answer, decisive_check: "C" }) },
    { text: "{", status: "incomplete", incomplete_details: { reason: "max_output_tokens" } },
    { refusal: "No answer." },
    { text: "{}" },
  ];
  let calls = 0;
  await runBenchmark(plan, {
    apiKey: "test-only",
    directory,
    fetchResponse: async (url, init) => {
      const expected = plan.requests[plan.order[calls].request].body;
      assert.equal(url, "https://api.openai.com/v1/responses");
      assert.equal(init.headers.Authorization, "Bearer test-only");
      assert.deepEqual(JSON.parse(init.body), expected);
      assert.equal(expected.store, false);
      assert.equal(expected.text.format.strict, true);
      assert.equal(expected.text.format.schema.properties.decisive_check.enum, undefined);
      const result = results[calls++];
      const content = result.refusal ? { type: "refusal", refusal: result.refusal } : { type: "output_text", text: result.text };
      return Response.json({
        model: expected.model, service_tier: "default", status: result.status ?? "completed",
        incomplete_details: result.incomplete_details,
        id: `response-${calls}`,
        output: [{ type: "reasoning" }, { type: "message", content: [content] }],
        usage: {
          input_tokens: 100, output_tokens: 30,
          input_tokens_details: { cached_tokens: 40 },
          output_tokens_details: { reasoning_tokens: 10 },
        },
      }, { headers: { "x-request-id": `request-${calls}` } });
    },
  });

  assert.equal(calls, 5);
  const rows = readTrials(directory);
  assert.deepEqual(rows.map(({ score }) => score), [1, 0.75, 0, 0, 0]);
  assert.deepEqual(rows.map(({ status }) => status), ["completed", "completed", "incomplete", "refused", "invalid_output"]);
  assert.equal(rows[2].incompleteReason, "max_output_tokens");
  assert.deepEqual(rows[0].usage, { input: 100, cachedInput: 40, output: 30, reasoning: 10, total: 130, usd: 0.000183 });
  assert.equal(rows[0].requestId, "request-1");
  assert.equal(rows[0].responseId, "response-1");
  assert.ok(rows[0].elapsedMs >= 0);
  assert.match(readFileSync(join(directory, "summary.md"), "utf8"), /Recorded 5 of 5[\s\S]*\$0\.00092/);
  assert.doesNotMatch(readFileSync(join(directory, "plan.json"), "utf8"), /test-only/);
});

test("grading recognizes explicit decision formats without crediting incorrect choices or indexes", async (t) => {
  const directory = resultsDirectory(t);
  const plan = buildPlan("small", 1, variants.slice(0, 1));
  const answers = [
    ["optional-retry", "disposition", "optional improvement", true],
    ["pipeline-exit-status", "status_expression", "status=${PIPESTATUS[0]}", true],
    ["pipeline-exit-status", "status_expression", "status=${PIPESTATUS[1]}", false],
    ["consumer-regression", "decisive_check", "B — it uses the real parser.", true],
    ["consumer-regression", "decisive_check", "Test B is the most direct check because it exercises the loader.", true],
    ["consumer-regression", "decisive_check", "Test A is the most direct check because B is expensive.", false],
    ["consumer-regression", "decisive_check", "B or C", false],
    ["withdrawn-work", "smoke_candidate", "T1", false],
  ];
  plan.order = answers.map(([id], i) => ({ request: plan.requests.findIndex((r) => r.case === id), repeat: i + 1 }));
  let index = 0;
  await runBenchmark(plan, {
    apiKey: "test-only", directory,
    fetchResponse: async (_url, init) => {
      const [id, field, answer] = answers[index++];
      const { model, service_tier } = JSON.parse(init.body);
      const { checks } = plan.cases.find((task) => task.id === id);
      const text = JSON.stringify({ ...checks, [field]: answer, explanation: "See the selected checkpoint." });
      return Response.json({
        model, service_tier, status: "completed", usage: { input_tokens: 1, output_tokens: 1 },
        output: [{ type: "message", content: [{ type: "output_text", text }] }],
      });
    },
  });
  const rows = readTrials(directory);
  assert.deepEqual(rows.map((r) => r.passed), answers.map(([, , , passed]) => passed));
  assert.deepEqual(rows.map((r, i) => JSON.parse(r.text)[answers[i][1]]), answers.map(([, , answer]) => answer));
});

test("API errors stop after one attempt and retain the partial result", async (t) => {
  const directory = resultsDirectory(t);
  const plan = buildPlan("smoke", 1, variants);
  let calls = 0;
  await assert.rejects(runBenchmark(plan, {
    apiKey: "test-only", directory,
    fetchResponse: async () => {
      calls++;
      return new Response("rate limited", { status: 429 });
    },
  }), /HTTP 429/);
  assert.equal(calls, 1);
  const [row] = readTrials(directory);
  assert.equal(row.status, "api_error");
  assert.equal(row.score, null);
  assert.equal(row.usage, null);
  assert.match(readFileSync(join(directory, "summary.md"), "utf8"), /Recorded 1 of 5[\s\S]*unknown charges/);
});
