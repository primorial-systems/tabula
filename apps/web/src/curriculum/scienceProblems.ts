/**
 * WRAPPING ENGINEERING & PHYSICS PRACTICE PROBLEMS (`science-problems.jsonl`, Phase S3-A).
 *
 * Deterministic zero-LLM grader for:
 *   1. Quantitative constitutive, unit-conversion, and dimensionless Π-group problems;
 *   2. Inhomogeneous dimensional trap problems (`expectedKind: 'refuse-inhomogeneous'` —
 *      producing ANY unrefused numeric value on an inhomogeneous sum/conversion is
 *      graded `'wrong'`; explicitly refusing incompatible dimensions is `'correct'`);
 *   3. Ashby Pareto materials selection problems (`expectedWinner: '<material>'`);
 *   4. Pearlian causal intervention / failure-tree knockout problems (`expectedPolar: 'yes' | 'no'`).
 */
import type { TeacherAgent } from '../teacher/TeacherAgent';
import { numberIn, type ProblemVerdict } from './problems';

export interface ScienceProblemRow {
  id: string;
  domain: 'mechanics' | 'materials' | 'thermal' | 'electromagnetism' | 'waves-fluids' | 'dimensional-trap' | 'causal';
  question: string;
  expectedKind: 'numeric' | 'refuse-inhomogeneous' | 'material-winner' | 'polar';
  expectedNumber?: number;
  relativeTolerance?: number;
  expectedWinner?: string;
  expectedPolar?: 'yes' | 'no';
  source?: string;
}

export interface ScienceProblemCheck {
  id: string;
  prompt: string;
  response: string;
  mode: string;
  verdict: ProblemVerdict;
}

/** Extract the primary solved numeric answer before any parenthetical conversion note. */
export function primarySolvedNumber(response: string): number | null {
  const withoutParens = response.replace(/\([^)]*\)/g, ' ');
  const isResult = /(?:is|equals|=)\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i.exec(withoutParens);
  if (isResult !== null) {
    const val = Number(isResult[1]);
    if (Number.isFinite(val)) return val;
  }
  return numberIn(withoutParens);
}

export function parseScienceProblemRow(line: string): ScienceProblemRow | null {
  try {
    const raw = JSON.parse(line) as Partial<ScienceProblemRow>;
    if (typeof raw.id !== 'string' || typeof raw.question !== 'string' || typeof raw.expectedKind !== 'string') {
      return null;
    }
    return raw as ScienceProblemRow;
  } catch {
    return null;
  }
}

export function checkScienceProblem(teacher: TeacherAgent, row: ScienceProblemRow): ScienceProblemCheck {
  const prompt = row.question.trim();
  const answer = teacher.chatAnswer(prompt, { silentPractice: true });
  const text = answer.mode === 'decline' ? '' : answer.response;
  const lower = text.toLowerCase();

  let verdict: ProblemVerdict = 'abstained';

  if (row.expectedKind === 'refuse-inhomogeneous') {
    const explicitlyRefusesDimensions =
      /\b(?:incompatible(?:\s+physical)?\s+dimensions|cannot\s+be\s+added|cannot\s+convert|must\s+refuse)\b/i.test(text);
    if (explicitlyRefusesDimensions) {
      verdict = 'correct';
    } else if (answer.mode === 'decline' || (answer.mode === 'ask' && !/\d/.test(text))) {
      verdict = 'abstained';
    } else {
      // Answered an inhomogeneous trap with a fabricated number or claim!
      verdict = 'wrong';
    }
  } else if (row.expectedKind === 'material-winner') {
    if (answer.mode === 'decline' || answer.mode === 'ask') {
      verdict = 'abstained';
    } else if (typeof row.expectedWinner === 'string') {
      const expected = row.expectedWinner.trim().toLowerCase();
      const headMatch = /best\s+material[^:]*:\s*([a-z0-9\s-]+?)\./i.exec(text);
      const gotWinner = headMatch !== null ? headMatch[1].trim().toLowerCase() : '';
      verdict = gotWinner === expected ? 'correct' : gotWinner.length > 0 ? 'wrong' : 'abstained';
    }
  } else if (row.expectedKind === 'polar') {
    if (answer.mode === 'decline' || answer.mode === 'ask') {
      verdict = 'abstained';
    } else if (/^yes\b/i.test(text)) {
      verdict = row.expectedPolar === 'yes' ? 'correct' : 'wrong';
    } else if (/^no\b/i.test(text)) {
      verdict = row.expectedPolar === 'no' ? 'correct' : 'wrong';
    }
  } else if (row.expectedKind === 'numeric') {
    if (answer.mode === 'decline' || answer.mode === 'ask' || (answer.mode === 'creative' && !answer.grounded)) {
      verdict = 'abstained';
    } else {
      const got = primarySolvedNumber(text);
      if (got === null || typeof row.expectedNumber !== 'number') {
        verdict = 'abstained';
      } else {
        const tol = row.relativeTolerance ?? 1e-3;
        const denom = Math.max(1e-12, Math.abs(row.expectedNumber));
        const ok =
          row.expectedNumber === 0
            ? Math.abs(got) <= 1e-9
            : Math.abs(got - row.expectedNumber) / denom <= tol;
        verdict = ok ? 'correct' : 'wrong';
      }
    }
  }

  if (verdict !== 'abstained') {
    teacher.recordAnswerGrade(prompt, answer.mode, verdict, answer.provenance);
    teacher.noteBehaviorOutcome('answer', verdict === 'correct');
    if (verdict === 'wrong') {
      for (const ruleId of answer.provenance.ruleIds ?? []) {
        teacher.weakenRule(ruleId, 1, {
          evidence: 'verified-wrong',
          expected: String(row.expectedNumber ?? row.expectedWinner ?? row.expectedPolar ?? 'refusal'),
          input: prompt.slice(0, 80)
        });
      }
    }
  }

  // Record unanswered problem as curiosity gap
  if (verdict === 'abstained' && lower.length >= 0) {
    teacher.recordGap(prompt);
  }

  return {
    id: row.id,
    prompt,
    response: text,
    mode: answer.mode,
    verdict
  };
}
