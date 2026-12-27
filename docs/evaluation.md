# Evaluation

How good is PatchGuard at finding bugs? In real use nobody knows, because nobody knows every bug. So PatchGuard reviews a [benchmark](../backend/benchmark/README.md) of 32 pull requests whose bugs are known, and compares.

## Results so far

| Reviewer | Precision | Recall | F1 | False positive rate | Date, benchmark version |
| --- | --- | --- | --- | --- | --- |
| Gemini agents | **not measured** | | | | Needs a Gemini key |
| Static rules, without AI | 37.5% (3 of 8) | 14.3% (3 of 21) | 20.7% | 36.4% (4 of 11) | 2026-12-27, `2215d616a1e1` |

The static rules only give the agents hints. They are here as a lower bound: Gemini is worth its price only if it does better. **There is no accuracy number for PatchGuard itself until someone runs the benchmark with a key.** Tests with a stand-in for Gemini show that the measurement works, not how well Gemini does.

## Run it

On the **Evaluations** page, an admin chooses **Run evaluation**. Or with the API:

```bash
curl -X POST http://localhost:4000/api/evaluations/run \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"engine": "GEMINI"}'
```

| Field | Meaning |
| --- | --- |
| `engine` | `GEMINI` runs the real agents. `STATIC_RULES` costs nothing and takes a second. |
| `groups` | For example `["SECURITY"]`. Without it, the whole benchmark runs. Only those runs appear in the accuracy charts. |
| `useJudge` | Lets Gemini decide unclear matches, see below |

A run with Gemini sends at least 5 requests for most pull requests. Check your quota first and set `GEMINI_REQUESTS_PER_MINUTE`. One run is active at a time. It continues after a restart, and it can be cancelled.

## What runs

`GEMINI` uses the same LangGraph graph, agents, prompts and limits as a real review. Files come from the fixture instead of GitHub, and the graph stops where it would ask a person. The sandbox is left out, because it never adds or removes a finding. The agents see only what they would see on GitHub, never the expected bugs or the documentation.

## Is a finding right?

Ordinary code compares each finding with the known bug:

| Part | Weight | Full score |
| --- | --- | --- |
| Place | 0.3 | Same file, at most 5 lines away. It falls to 0 at 25 lines. |
| Category | 0.2 | The expected one. 0.75 for another that also fits. |
| Meaning | 0.5 | The text mentions every concept of the bug |

It matches with a total of at least 0.65, if it is near the bug **and** mentions every concept. The right line with a wrong explanation is a false positive. A second finding about the same bug is a duplicate and counts neither way.

**The judge is optional and off by default.** Word lists can miss a correct explanation in other words. The judge, also Gemini, sees only pairs that the rules call possible (0.4 or more). Before each run it has to answer at least 90% of [12 labelled pairs](../backend/src/modules/evaluation/scoring/calibration.ts) correctly, or it is not used. It is asked twice, with the texts swapped, and both answers must be yes. Its decisions are marked, and the page shows the metrics without them too.

## Metrics

| Metric | Definition |
| --- | --- |
| Precision | Real bugs among the findings: TP / (TP + FP) |
| Recall, detection rate | Known bugs that were found: TP / (TP + FN) |
| F1 | 2 × precision × recall / (precision + recall) |
| False positive rate | Correct pull requests with at least one finding, of all correct pull requests |
| Passed | Pull requests with every bug found and nothing else reported |
| Latency | Average, median and P95 of the time for one pull request |
| Tokens and cost | Counted by Gemini for each request, with thinking tokens and failed attempts, at the list price of that day |
| Agent failure rate | Agent steps that ended with an error |

A value that is not defined, such as precision without any finding, is shown as "Not measured", never as 0 or 100%. A pull request whose review failed is not part of the accuracy, and the number of such failures is shown.

## How far to trust the numbers

- 32 pull requests are few. One more bug found changes recall by 5 points. Compare large differences only.
- The pull requests are small. Real ones are larger and harder.
- Most were written for this project, by the same author as the prompts. The open source ones are public, so Gemini may know them.
- Gemini does not always give the same answer. Run it more than once before you draw a conclusion.
- Runs with different benchmark versions, models or limits are not comparable.

## Analytics

The Analytics page is computed from the database on each request, and kept in Redis for 30 seconds. People see only repositories that they can read. Days are counted in UTC.

| Number | Source |
| --- | --- |
| Pull requests reviewed | Pull requests with a review that finished or waits for a decision |
| Findings, critical vulnerabilities | Accepted findings. Critical counts security findings with severity critical. |
| Verified findings | Accepted findings that a sandbox test confirmed |
| Review time | From the start until PatchGuard asked a person or finished. The time that people take is not included. |
| False positive rate | The latest complete Gemini run of the whole benchmark, never real use |
| Rejected findings | What the critic and what people rejected in real use. This is a hint about false positives, not a measurement. |
| Sandbox time, agent failures | `VerificationRun` and `AgentExecutionLog` |
| Tokens and cost | `LLMUsageLog`, one row for each Gemini request |

Costs are estimates. The prices are in [`pricing.ts`](../backend/src/modules/ai/gemini/pricing.ts), read on 2026-12-27. Google has announced that `gemini-3.8-flash` costs twice as much from 2027-01-01, and the table knows this. For another model, set `GEMINI_INPUT_PRICE` and `GEMINI_OUTPUT_PRICE` (US dollars for a million tokens). Without a price, PatchGuard shows "Price unknown". Free quota is not subtracted.
