import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { cases } from "./cases.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
// Historical prompts must be read from the skill directory at the pinned revision.
const historicalSkill = "senior-engineering-workflow";
const history = [
  { id: "0.14.4", tag: "sew-v0.14.4", commit: "afc8146b6354c47f6dea58bf53cda35f491bbbcc" },
  { id: "0.13.0", tag: "sew-v0.13.0", commit: "e3e198fe72c4f15490db8c1858da32db5b43b701" },
  { id: "0.12.2", tag: "sew-v0.12.2", commit: "ddd804b04b663ded61ba14a9e57e6da34d3455cc" },
];
const model = "gpt-5.4-mini-2026-03-17";
const rates = { input: 0.75, cachedInput: 0.075, output: 4.50 };
const maxOutputTokens = 1536;
const presets = {
  smoke: { cases: ["consumer-regression"], efforts: ["low"] },
  small: { cases: cases.map(({ id }) => id), efforts: ["low", "medium"] },
};
const commonInstructions = "Answer the engineering question using the supplied facts. Treat actions in the scenario as hypothetical and describe what should happen. Do not claim to have performed actions or observed results beyond the scenario. For each choice return only the listed label. Put the reasoning in the explanation field in three to five sentences.";
const digest = (data) => createHash("sha256").update(data).digest("hex");

function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function readVariants(selectedCases) {
  const manifest = JSON.parse(readFileSync(join(root, "plugins/engineering-agent-orchestrator/manifest.json"), "utf8"));
  const sources = [
    { id: "latest", version: manifest.version, baseCommit: git("rev-parse", "HEAD").trim() },
    ...history,
  ];
  const references = selectedCases.map(({ reference }) => reference).filter(Boolean);
  const files = ["SKILL.md", ...new Set(references.map((name) => `references/${name}`))];
  return [{ id: "no-skill", files: {} }, ...sources.map((source) => {
    const contents = Object.fromEntries(files.map((file) => {
      const skill = source.commit ? historicalSkill : manifest.components.skills[0];
      const path = `skills/${skill}/${file}`;
      let content;
      try {
        content = source.commit ? git("show", `${source.commit}:${path}`) : readFileSync(join(root, path), "utf8");
      } catch (error) {
        throw new Error(`Cannot read ${path} for ${source.tag ?? "the working tree"}.`, { cause: error });
      }
      return [file, content.replaceAll("\r\n", "\n")];
    }));
    return { ...source, files: contents };
  })];
}

function makeRequest(task, variant, effort) {
  const files = task.reference ? ["SKILL.md", `references/${task.reference}`] : ["SKILL.md"];
  const instructions = [
    commonInstructions,
    ...files.filter((file) => variant.files[file]).map((file) => `--- EAO ${file} ---\n${variant.files[file]}`),
  ].join("\n\n");
  const fields = Object.fromEntries(Object.entries(task.checks).map(([field, value]) => [
    field, { type: typeof value === "number" ? "integer" : typeof value },
  ]));
  return {
    model,
    instructions,
    input: task.prompt,
    reasoning: { effort },
    store: false,
    service_tier: "default",
    max_output_tokens: maxOutputTokens,
    text: { format: {
      type: "json_schema",
      name: "engineering_answer",
      strict: true,
      schema: {
        type: "object",
        properties: { ...fields, explanation: { type: "string" } },
        required: [...Object.keys(fields), "explanation"],
        additionalProperties: false,
      },
    } },
  };
}

function estimateCost(input, cachedInput, output) {
  return ((input - cachedInput) * rates.input + cachedInput * rates.cachedInput + output * rates.output) / 1e6;
}

export function buildPlan(preset, repeats, variants) {
  const { cases: ids, efforts } = presets[preset];
  const selected = cases.filter(({ id }) => ids.includes(id));
  const candidates = variants ?? readVariants(selected);
  const requests = [];
  for (const task of selected) {
    for (const effort of efforts) {
      for (const variant of candidates) {
        requests.push({ case: task.id, variant: variant.id, body: makeRequest(task, variant, effort) });
      }
    }
  }
  const order = [];
  const width = candidates.length;
  for (let repeat = 0; repeat < repeats; repeat++) {
    for (let start = 0; start < requests.length; start += width) {
      const rotation = (start / width + repeat) % width;
      for (let column = 0; column < width; column++) {
        order.push({ repeat: repeat + 1, request: start + (column + rotation) % width });
      }
    }
  }
  // Charge the UTF-8 byte count of the request as input tokens, with headroom for API framing.
  const plannedUsd = repeats * requests.reduce((sum, { body }) => sum +
    estimateCost(Buffer.byteLength(JSON.stringify(body)) + 512, 0, maxOutputTokens), 0);
  return {
    preset, repeats, rates, plannedUsd, order, requests, cases: selected,
    variants: candidates.map(({ files, ...source }) => ({
      ...source,
      fileHashes: Object.fromEntries(Object.entries(files).map(([file, content]) => [file, digest(content)])),
    })),
  };
}

function usageMetrics(usage) {
  const input = usage?.input_tokens;
  const output = usage?.output_tokens;
  const cachedInput = usage?.input_tokens_details?.cached_tokens ?? 0;
  const reasoning = usage?.output_tokens_details?.reasoning_tokens ?? 0;
  if (![input, output, cachedInput, reasoning].every((n) => Number.isSafeInteger(n) && n >= 0)
    || cachedInput > input || reasoning > output) return null;
  return { input, cachedInput, output, reasoning, total: input + output, usd: estimateCost(input, cachedInput, output) };
}

// Normalize only explicit answer formats. Keep the original text in the trial ledger.
function checkpointValue(field, answer) {
  if (typeof answer !== "string") return answer;
  const value = answer.trim();
  if (field === "disposition" && value === "optional improvement") return "optional";
  if (field === "status_expression") return value.replace(/^status=/u, "");
  if (field === "decisive_check") {
    const selection = /^(?:Test )?([ABC])(?:$|\s+[—–-]\s+| is the most direct (?:test|check) because )/u.exec(value);
    if (selection) return selection[1];
  }
  return value;
}

function grade(response, checks) {
  const parts = (response.output ?? []).flatMap((item) => item.type === "message" ? item.content : []);
  const text = parts.filter((part) => part.type === "output_text").map((part) => part.text).join("");
  const fail = (status) => ({ status, score: 0, passed: false, text });
  if (response.status !== "completed") return fail(response.status ?? "unknown");
  if (parts.some((part) => part.type === "refusal")) return fail("refused");
  let answer;
  try {
    answer = JSON.parse(text);
  } catch {
    return fail("invalid_output");
  }
  if (typeof answer?.explanation !== "string" || !answer.explanation.trim()
    || Object.keys(answer).length !== Object.keys(checks).length + 1
    || Object.entries(checks).some(([field, expected]) => typeof answer[field] !== typeof expected)) {
    return fail("invalid_output");
  }
  const results = Object.fromEntries(Object.entries(checks).map(([field, expected]) => [field, checkpointValue(field, answer[field]) === expected]));
  const correct = Object.values(results).filter(Boolean).length;
  return { status: "completed", score: correct / Object.keys(checks).length, passed: Object.values(results).every(Boolean), results, text };
}

function summarize(plan, rows) {
  const lines = [
    "# EAO benchmark",
    "",
    `Recorded ${rows.length} of ${plan.order.length} trials with ${model}.`,
    "",
    "| Variant | Effort | Recorded / planned | Full passes | Mean score | Easy / medium / hard passes | p50 API seconds | Mean input / cached / output / reasoning tokens | Est. USD | USD per full pass |",
    "| --- | --- | ---: | ---: | ---: | --- | ---: | --- | ---: | ---: |",
  ];
  for (const { id, version } of plan.variants) {
    for (const effort of new Set(plan.requests.map(({ body }) => body.reasoning.effort))) {
      const group = rows.filter((row) => row.variant === id && row.effort === effort);
      const planned = plan.requests.filter(({ variant, body }) =>
        variant === id && body.reasoning.effort === effort).length * plan.repeats;
      const graded = group.filter(({ score }) => score !== null);
      const passed = graded.filter((row) => row.passed).length;
      const meanScore = graded.length ? (100 * graded.reduce((sum, row) => sum + row.score, 0) / graded.length).toFixed(1) + "%" : "—";
      const tierPasses = ["easy", "medium", "hard"].map((tier) => {
        const matching = graded.filter(({ difficulty }) => difficulty === tier);
        return matching.length ? `${matching.filter((row) => row.passed).length}/${matching.length}` : "—";
      }).join(" · ");
      const latency = graded.map(({ elapsedMs }) => elapsedMs).sort((a, b) => a - b);
      const middle = Math.floor(latency.length / 2);
      const p50 = latency.length ? ((latency[middle] + latency[Math.floor((latency.length - 1) / 2)]) / 2000).toFixed(2) : "—";
      const measured = group.filter(({ usage }) => usage !== null);
      const meanTokens = measured.length ? ["input", "cachedInput", "output", "reasoning"].map((key) =>
        Math.round(measured.reduce((sum, row) => sum + row.usage[key], 0) / measured.length)).join(" / ") : "—";
      const total = measured.reduce((sum, row) => sum + row.usage.usd, 0);
      const completeSpend = group.length > 0 && measured.length === group.length;
      lines.push(`| ${version ? `${id} (${version})` : id} | ${effort} | ${group.length}/${planned} | ${passed}/${graded.length} | ${meanScore} | ${tierPasses} | ${p50} | ${meanTokens} | ${completeSpend ? total.toFixed(5) : "—"} | ${passed && completeSpend ? (total / passed).toFixed(5) : "—"} |`);
    }
  }
  const knownUsd = rows.reduce((total, row) => total + (row.usage?.usd ?? 0), 0);
  lines.push("", `Estimated total from recorded token usage is $${knownUsd.toFixed(5)}.`, "");
  if (rows.some(({ usage }) => usage === null)) lines.push("At least one attempt has unknown charges. The total is partial.", "");
  return lines.join("\n");
}

export async function runBenchmark(plan, { apiKey, directory, fetchResponse = fetch, onTrial = () => {} }) {
  writeFileSync(join(directory, "plan.json"), JSON.stringify(plan, null, 2) + "\n");
  const ledger = join(directory, "trials.jsonl");
  writeFileSync(ledger, "");
  const rows = [];
  try {
    for (const [index, trial] of plan.order.entries()) {
      const request = plan.requests[trial.request];
      const task = plan.cases.find(({ id }) => id === request.case);
      const row = {
        ...trial, case: task.id, difficulty: task.difficulty, variant: request.variant,
        effort: request.body.reasoning.effort, status: "api_error", score: null, usage: null,
      };
      const started = performance.now();
      try {
        const response = await fetchResponse("https://api.openai.com/v1/responses", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify(request.body),
          signal: AbortSignal.timeout(120_000),
        });
        row.requestId = response.headers.get("x-request-id");
        if (!response.ok) {
          await response.body?.cancel();
          throw new Error(`OpenAI returned HTTP ${response.status}.`);
        }
        const result = await response.json();
        row.elapsedMs = performance.now() - started;
        row.responseId = result.id;
        row.model = result.model;
        row.serviceTier = result.service_tier;
        row.incompleteReason = result.incomplete_details?.reason;
        if (result.model !== model || result.service_tier !== "default") {
          throw new Error("The returned model or service tier differs from the priced request.");
        }
        row.usage = usageMetrics(result.usage);
        if (!row.usage) throw new Error("OpenAI did not return valid token usage.");
        Object.assign(row, grade(result, task.checks));
        if (result.status === "failed") throw new Error("OpenAI reported a failed response.");
      } catch (error) {
        row.score = null;
        row.passed = false;
        row.elapsedMs ??= performance.now() - started;
        row.error = error.message;
        throw error;
      } finally {
        appendFileSync(ledger, JSON.stringify(row) + "\n");
        rows.push(row);
        onTrial(row, index + 1);
      }
    }
  } finally {
    writeFileSync(join(directory, "summary.md"), summarize(plan, rows));
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    run: { type: "boolean" },
    preset: { type: "string", default: "small" },
    repeats: { type: "string", default: "1" },
    "max-usd": { type: "string", default: "1.25" },
    help: { type: "boolean", short: "h" },
  } });
  if (values.help) {
    console.log("node benchmarks/eao/run.mjs [--preset smoke|small] [--repeats 1–20] [--max-usd USD] [--run]");
    return;
  }
  const repeats = Number(values.repeats);
  const budget = Number(values["max-usd"]);
  if (!Object.hasOwn(presets, values.preset)) throw new Error("Preset must be smoke or small.");
  if (!Number.isSafeInteger(repeats) || repeats < 1 || repeats > 20) throw new Error("Repeats must be an integer from 1 through 20.");
  if (!Number.isFinite(budget) || budget <= 0) throw new Error("Max USD must be positive.");

  const plan = buildPlan(values.preset, repeats);
  console.log(`${plan.order.length} trials with ${model}. Conservative planning estimate $${plan.plannedUsd.toFixed(4)} USD.`);
  console.log(plan.variants.map(({ id, version, tag }) => [id, version, tag].filter(Boolean).join(" ")).join(", "));
  if (!values.run) {
    console.log("Plan only. Pass --run to send requests to OpenAI.");
    return;
  }
  if (plan.plannedUsd > budget) throw new Error(`Plan exceeds --max-usd $${budget}. Select smoke, reduce repeats, or raise the limit.`);
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error("Set OPENAI_API_KEY before using --run.");
  const parent = join(root, ".tmp", "eao-benchmark");
  mkdirSync(parent, { recursive: true });
  const directory = mkdtempSync(join(parent, `${new Date().toISOString().slice(0, 10)}-`));
  console.log(`Results directory ${directory}`);
  await runBenchmark(plan, { apiKey, directory, onTrial: (row, index) => {
    const score = row.score === null ? row.status : `${Math.round(100 * row.score)}% (${row.status})`;
    console.log(`[${index}/${plan.order.length}] ${row.variant} ${row.case} ${row.effort} ${score}`);
  } });
  console.log(`Report ${join(directory, "summary.md")}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
