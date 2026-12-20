# EAO prompt benchmark

Compare the current Engineering Agent Orchestrator skill with three earlier revisions and a no-skill control using the OpenAI Responses API. The six questions cover defect diagnosis, test selection, failure reporting, follow-up coordination, and release acceptance. Two questions at each difficulty give the run an easy, medium, and hard split.

## Run from the repository root

```sh
node benchmarks/eao/run.mjs
node benchmarks/eao/run.mjs --preset smoke --run
node benchmarks/eao/run.mjs --run
```

Set `OPENAI_API_KEY` in your environment before using `--run`. The first command resolves the prompts and prints a cost estimate locally. It is also available as `npm run benchmark:eao`. The smoke run uses one question at low reasoning effort across all five variants, for five calls. The default run uses all six questions at low and medium effort, for 60 calls. Add `--repeats 3 --max-usd 4` for three samples per condition with a $4 planning limit. The default planning limit is $1.25. The runner requires Node.js 22 or later and Git.

The three pinned revisions predate the rename. The benchmark reads their original skill paths. For a shallow checkout missing these commits, fetch the original tags.

```sh
git fetch origin tag sew-v0.14.4 tag sew-v0.13.0 tag sew-v0.12.2
```

## What changes between variants

| Variant | Prompt source |
| --- | --- |
| No skill | Shared instructions and question only |
| Latest | Canonical skill files in the working tree, including local edits |
| 0.14.4 | Released skill after test-selection and scope-preservation updates |
| 0.13.0 | Earlier four-role workflow with explicit authorized instruction sources |
| 0.12.2 | Earlier four-role workflow before that instruction-source change |

The committed 0.15 skill content matches 0.14.4, so the benchmark uses 0.14.4 for that prompt. Historical variants use pinned commit SHAs. A trial supplies the canonical `SKILL.md` and, where the question calls for it, one relevant reference from the same revision. Every variant receives the same question and response schema. This is a single-response benchmark of engineering answers. Reference material is provided up front, and role assignments are hypothetical. Native host activation, dynamic file reads, subagent execution, and code changes are outside the measured workload.

Requests are serial and rotate the variant order across question and effort blocks. The model snapshot, standard service tier, and 1,536-output-token limit are fixed. Provider prompt caching may change cost and latency, so cached input is recorded. Latency measures the time from starting the request through reading the response. The runner makes one generation request per trial and stops on API errors without retrying. [OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) · [GPT-5.4 mini pricing and settings](https://developers.openai.com/api/docs/models/gpt-5.4-mini)

## Read the results

- `summary.md` compares each variant and effort by full passes, mean checkpoint score, difficulty, median latency, mean tokens, and estimated cost. Cost per full pass includes spend on failed trials.
- `trials.jsonl` records each response's answer, checkpoint results, token usage, elapsed time, and response identity. Incomplete and refused answers score zero. An API failure halts the run and is left ungraded.
- `plan.json` captures the exact requests, order, grading keys, prices, source commits, and skill file hashes. All three files are under `.tmp/eao-benchmark/`.

Each question has four equally weighted, locally graded checkpoints and an explanation you can review when scores tie. A full pass requires all four checkpoints. Grading uses no API calls, and the answer key stays local. Six questions can reveal tradeoffs on this sample. Repeat promising comparisons to see how much the estimates vary.

The grader compares decision fields, leaving the explanation for human review. It trims surrounding whitespace and accepts a few equivalent forms seen in earlier runs, including “optional improvement”, a Bash expression assigned to `status`, and a test label followed by an explanation. The ledger retains the submitted text. Compare variants within the same run because earlier grading rules counted some of these forms as failures.

The preflight counts each UTF-8 request byte as one uncached input token, adds headroom for API framing, and assumes the full output allowance is used. The limit applies to this planning estimate. After the run, costs use reported input, cached input, and output tokens at the documented standard rates. Reasoning tokens are included in output. Billing may differ from the estimate.
