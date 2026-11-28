import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { run } from './solve.js';

interface DiffInput {
  old: string;
  new: string;
}

interface TestCase {
  id: string | number;
  input: DiffInput;
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const casesPath = join(inputDir, 'cases.json');
const answersPath = join(outputDir, 'answers.json');

const cases: TestCase[] = JSON.parse(readFileSync(casesPath, 'utf8'));
const answers: string[] = new Array(cases.length);

for (let i = 0; i < cases.length; i++) {
  answers[i] = run(cases[i].input);
}

mkdirSync(outputDir, { recursive: true });
writeFileSync(answersPath, JSON.stringify(answers), 'utf8');
