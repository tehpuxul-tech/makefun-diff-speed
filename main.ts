// Driver for the makefun-diff-speed entry. The harness runs
// `node /bot/main.ts` (node22). It reads every case from
// /input/cases.json, a JSON array of { id, input } objects where each
// input is { old, new }, answers each one alone with run() from
// solve.js, and writes /output/answers.json: a JSON array of the
// answers, one per case and in the cases' order. Outside a container,
// MAKEFUN_INPUT_DIR and MAKEFUN_OUTPUT_DIR stand in for /input and
// /output.

import * as fs from "node:fs";
import * as path from "node:path";
import { setFlagsFromString } from "node:v8";

// The house baseline runs with incremental marking off, and an entry
// may tune V8's flags too, so switch it off before solve.js loads and
// any of its work runs under it.
setFlagsFromString("--no-incremental-marking");

type Solver = {
  run: (input: { old: string; new: string }) => string;
};

interface DiffCase {
  id: string;
  input: { old: string; new: string };
}

const solver = (await import("./solve.js")) as Solver;

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

const raw = fs.readFileSync(path.join(inputDir, "cases.json"), "utf8");
const caseList = JSON.parse(raw) as DiffCase[];

const results: string[] = [];
for (const one of caseList) {
  results.push(solver.run(one.input));
}

fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(
  path.join(outputDir, "answers.json"),
  JSON.stringify(results),
);

console.log(`diff-speed: answered ${results.length} case(s)`);
