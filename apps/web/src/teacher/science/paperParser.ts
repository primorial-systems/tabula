/**
 * PHASE B1 — STRUCTURED SCIENTIFIC MANUSCRIPT PARSER (`paperParser.ts`).
 *
 * Parses LaTeX (`.tex`), Markdown (`.md`), and plain-text / PDF-extracted
 * scientific manuscripts into an immutable `ParsedManuscript` with exact
 * 1-based line numbers for every section, symbol definition, parameter value,
 * algebraic equation AST, data table, prose quantitative claim, and citation.
 *
 * Zero side effects: never mutates `TeacherAgent` or `SemanticObserver`.
 */

import { CODATA_PHYSICAL_CONSTANTS } from '../../curriculum/scienceConstants';
import { rational, type Rational } from '../rules/rat';
import {
  DEFINITIONAL_ONLY,
  DIMENSIONLESS,
  dimDiv,
  dimMul,
  dimPow,
  inBaseUnits,
  unitFor,
  type Dimension,
  type LearnedScales,
  type Unit
} from './dimensions';
import { exactRationalFromNumber } from './livePorts';

export type ManuscriptSectionKind =
  | 'abstract'
  | 'introduction'
  | 'methods'
  | 'results'
  | 'discussion'
  | 'conclusion'
  | 'references'
  | 'body';

export interface ParsedLine {
  line: number;
  text: string;
}

export interface ParsedSection {
  heading: string;
  kind: ManuscriptSectionKind;
  startLine: number;
  endLine: number;
  text: string;
  lines: ParsedLine[];
}

export interface ParsedSymbolDef {
  symbol: string;
  canonicalSymbol: string;
  quantityName: string;
  unitRaw: string | null;
  unit: Unit | null;
  dimension: Dimension | null;
  line: number;
  source: 'manuscript' | 'codata';
}

export interface ParsedParameterValue {
  symbol: string;
  canonicalSymbol: string;
  quantityName: string | null;
  rawValue: number;
  unitRaw: string | null;
  unit: Unit | null;
  valueSI: number | null;
  line: number;
  section: string;
}

export type EqAstNode =
  | { kind: 'number'; text: string; value: number }
  | { kind: 'symbol'; name: string }
  | { kind: 'add'; left: EqAstNode; right: EqAstNode }
  | { kind: 'sub'; left: EqAstNode; right: EqAstNode }
  | { kind: 'mul'; left: EqAstNode; right: EqAstNode }
  | { kind: 'div'; left: EqAstNode; right: EqAstNode }
  | { kind: 'pow'; base: EqAstNode; exponent: Rational; nonNumericExp?: EqAstNode }
  | { kind: 'func'; fn: 'exp' | 'ln' | 'log' | 'sin' | 'cos' | 'tan' | 'tanh'; arg: EqAstNode }
  | { kind: 'derivative'; order: number; expr: EqAstNode; wrt: string | 'spatial-nabla' };

export interface ParsedEquation {
  id: string;
  label?: string;
  raw: string;
  lhsRaw: string;
  rhsRaw: string;
  ast: { lhs: EqAstNode; rhs: EqAstNode } | null;
  symbolsUsed: string[];
  line: number;
  section: string;
  sectionKind: ManuscriptSectionKind;
}

export interface ParsedTableHeader {
  raw: string;
  name: string;
  unitRaw: string | null;
  unit: Unit | null;
  dimension: Dimension | null;
}

export interface ParsedTableCell {
  raw: string;
  value: number | null;
  uncertainty: number | null;
}

export interface ParsedTableRow {
  line: number;
  label: string;
  cells: ParsedTableCell[];
}

export interface ParsedTable {
  id: string;
  caption: string;
  line: number;
  section: string;
  sectionKind: ManuscriptSectionKind;
  headers: ParsedTableHeader[];
  rows: ParsedTableRow[];
  hasUncertainty: boolean;
}

export interface ParsedQuantitativeClaim {
  entity: string | null;
  metric: string;
  value: number;
  uncertainty: number | null;
  unitRaw: string;
  unit: Unit | null;
  dimension: Dimension | null;
  isRelativePct: boolean;
  comparisonKind?: 'improvement' | 'reduction' | 'ratio' | 'absolute';
  baselineEntity?: string | null;
  section: string;
  sectionKind: ManuscriptSectionKind;
  line: number;
  sentence: string;
}

export interface ParsedInTextCitation {
  key: string;
  line: number;
  section: string;
  sectionKind: ManuscriptSectionKind;
  sentence: string;
}

export interface ParsedBibliographyEntry {
  key: string;
  raw: string;
  title?: string;
  year?: number;
  doi?: string;
  arxivId?: string;
  line: number;
}

export interface ParsedPremiseEdge {
  from: string;
  predicate: 'causes' | 'requires' | 'assumes' | 'implies';
  to: string;
  line: number;
  section: string;
  sentence: string;
}

export interface ParsedConjectureCandidate {
  id: string;
  claim: string;
  kind: 'theorem' | 'proposition' | 'conjecture' | 'hypothesis' | 'novel-law';
  section: string;
  line: number;
  falsifierHint: string | null;
  regimeHint: string | null;
}

export interface AuthorBlindResult {
  blindedText: string;
  redactedLines: number;
  strippedFields: string[];
}

export interface ParsedManuscript {
  title: string;
  titleLine: number;
  abstractText: string;
  abstractLine: number | null;
  sections: ParsedSection[];
  symbols: Map<string, ParsedSymbolDef>;
  symbolList: ParsedSymbolDef[];
  parameters: Map<string, ParsedParameterValue>;
  parameterList: ParsedParameterValue[];
  equations: ParsedEquation[];
  tables: ParsedTable[];
  claims: ParsedQuantitativeClaim[];
  premiseEdges: ParsedPremiseEdge[];
  conjectureCandidates: ParsedConjectureCandidate[];
  citations: {
    inText: ParsedInTextCitation[];
    references: ParsedBibliographyEntry[];
  };
  rawLines: string[];
}

/**
 * Author-blind ephemeral preprocessor: strips `\author{...}`, `\affil{...}`,
 * `\address{...}`, `\email{...}`, `\thanks{...}`, `\date{...}`, `\lhead{...}`,
 * acknowledgment sections, and Markdown author/ORCID lines while preserving
 * exact 1-based line numbers via `% [AUTHOR_BLIND_REDACTED]` placeholders.
 */
export function blindManuscriptForReferee(rawText: string): AuthorBlindResult {
  const normalized = rawText.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const strippedFields = new Set<string>();
  let redactedLines = 0;

  const redactMacroLines = (macroName: string, fieldLabel: string): void => {
    const joined = lines.join('\n');
    const needle = `\\${macroName}`;
    let searchFrom = 0;
    const lineOffsets: number[] = [];
    let acc = 0;
    for (const l of lines) {
      lineOffsets.push(acc);
      acc += l.length + 1;
    }
    const charToLine = (pos: number): number => {
      let lo = 0;
      let hi = lineOffsets.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (lineOffsets[mid] <= pos) lo = mid + 1;
        else hi = mid - 1;
      }
      return Math.max(0, hi);
    };

    while (searchFrom < joined.length) {
      const hit = joined.indexOf(needle, searchFrom);
      if (hit === -1) break;
      const nextCh = joined[hit + needle.length] ?? '';
      if (/[A-Za-z]/.test(nextCh)) {
        searchFrom = hit + needle.length;
        continue;
      }
      let p = hit + needle.length;
      while (p < joined.length && (joined[p] === ' ' || joined[p] === '\t' || joined[p] === '\n')) p += 1;
      if (joined[p] === '[') {
        const closeBracket = joined.indexOf(']', p);
        if (closeBracket !== -1) p = closeBracket + 1;
        while (p < joined.length && (joined[p] === ' ' || joined[p] === '\t')) p += 1;
      }
      if (joined[p] === '{') {
        let depth = 0;
        let endIdx = -1;
        for (let i = p; i < joined.length; i += 1) {
          if (joined[i] === '{') depth += 1;
          else if (joined[i] === '}') {
            depth -= 1;
            if (depth === 0) {
              endIdx = i;
              break;
            }
          }
        }
        if (endIdx !== -1) {
          const startL = charToLine(hit);
          const endL = charToLine(endIdx);
          for (let ln = startL; ln <= endL; ln += 1) {
            if (!lines[ln].startsWith('% [AUTHOR_BLIND_REDACTED]')) {
              lines[ln] = '% [AUTHOR_BLIND_REDACTED]';
              redactedLines += 1;
            }
          }
          strippedFields.add(fieldLabel);
          searchFrom = endIdx + 1;
          continue;
        }
      }
      searchFrom = hit + needle.length;
    }
  };

  for (const [macro, label] of [
    ['author', 'author'],
    ['affil', 'affiliation'],
    ['affiliation', 'affiliation'],
    ['address', 'address'],
    ['email', 'email'],
    ['thanks', 'acknowledgment'],
    ['orcid', 'orcid'],
    ['date', 'date'],
    ['lhead', 'running-header']
  ] as const) {
    redactMacroLines(macro, label);
  }

  let inAckBlock = false;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (/\\begin\{acknowledgments?\}/i.test(trimmed) || /^\\section\*?\{acknowledg/i.test(trimmed)) {
      inAckBlock = true;
      strippedFields.add('acknowledgment');
    } else if (inAckBlock && (/^\\(?:section|begin\{thebibliography\}|end\{document\}|bibliographystyle)/.test(trimmed))) {
      inAckBlock = false;
    }
    if (inAckBlock) {
      if (!lines[i].startsWith('% [AUTHOR_BLIND_REDACTED]')) {
        lines[i] = '% [AUTHOR_BLIND_REDACTED]';
        redactedLines += 1;
      }
      if (/\\end\{acknowledgments?\}/i.test(trimmed)) inAckBlock = false;
      continue;
    }
    if (/^(?:\*\*)?(?:Authors?|Affiliations?|ORCID|Correspondence|Email)(?:\*\*)?:\s+/i.test(trimmed)) {
      lines[i] = '% [AUTHOR_BLIND_REDACTED]';
      redactedLines += 1;
      strippedFields.add('markdown-author-header');
    }
  }

  return {
    blindedText: lines.join('\n'),
    redactedLines,
    strippedFields: [...strippedFields]
  };
}

// ── Unit Expression & Symbol Normalizers ───────────────────────────────────

export function normalizeSymbolToken(sym: string): string {
  let s = sym
    .trim()
    .replace(/^\$+|\$+$/g, '')
    .replace(/\^\s*\{\s*(?:\\star|\\dagger|\\prime|\\top|\\mathsf\{T\}|\\mathrm\{[^}]*\}|\([A-Za-z0-9]+\)|\*)\s*\}/g, '')
    .replace(/\^\s*(?:\\star|\\dagger|\\prime|\\top|\*)/g, '')
    .replace(/\\(?:mathrm|mathit|mathbf|mathsf|mathcal|mathbb|boldsymbol|vec|hat|bar|tilde|dot|ddot|overline|underline|text)\{([^}]*)\}/g, '$1');
  s = replaceMacro1(s, '_', (sub) => {
    const cleanSub = sub
      .replace(/\\(?:mathrm|mathit|mathbf|mathsf|mathcal|text)\{([^}]*)\}/g, '$1')
      .replace(/\\([A-Za-z]+)/g, '$1')
      .replace(/[^A-Za-z0-9+-]/g, '');
    return cleanSub.length > 0 ? `_${cleanSub}` : '';
  });
  return s
    .replace(/_\\([A-Za-z]+)/g, '_$1')
    .replace(/\\([a-zA-Z]+)/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, '')
    .trim();
}

const COMPOUND_UNIT_SHORTHANDS: Readonly<Record<string, string>> = {
  'w/m^2': 'watt per square meter',
  'w/m2': 'watt per square meter',
  'w*m^-2': 'watt per square meter',
  'w/(m*k)': 'watt per meter kelvin',
  'w/m*k': 'watt per meter kelvin',
  'w/(m^2*k)': 'watt per square meter kelvin',
  'w/(m2*k)': 'watt per square meter kelvin',
  'w*m^-2*k^-1': 'watt per square meter kelvin',
  'w*m^-1*k^-1': 'watt per meter kelvin',
  'j/(kg*k)': 'joule per kilogram kelvin',
  'j/kg*k': 'joule per kilogram kelvin',
  'j/(mol*k)': 'joule per mole kelvin',
  'j/mol*k': 'joule per mole kelvin',
  'j/k': 'joule per kelvin',
  'j/kg': 'joule per kilogram',
  'j*s': 'joule second',
  'kg/m^3': 'kilogram per cubic meter',
  'kg/m3': 'kilogram per cubic meter',
  'kg*m^-3': 'kilogram per cubic meter',
  'g/cm^3': 'gram per cubic centimeter',
  'kg/mol': 'kilogram per mole',
  'g/mol': 'gram per mole',
  'm/s': 'meter per second',
  'm*s^-1': 'meter per second',
  'm/s^2': 'meter per second squared',
  'm/s2': 'meter per second squared',
  'm*s^-2': 'meter per second squared',
  'm^2/s': 'square meter per second',
  'm2/s': 'square meter per second',
  'pa*s': 'pascal second',
  'mpa*s': 'millipascal second',
  'pa*s/m': 'pascal second per meter',
  'n/m': 'newton per meter',
  'n/m^2': 'pascal',
  'n/m2': 'pascal',
  'mn*m/kg': 'megajoule per kilogram',
  'mpa*m^0.5': 'megapascal root meter',
  'mpa*m^(1/2)': 'megapascal root meter',
  'mpa*sqrt(m)': 'megapascal root meter',
  'pa*m^0.5': 'pascal root meter',
  'pa*sqrt(m)': 'pascal root meter',
  'v/m': 'volt per meter',
  'a/m': 'ampere per meter',
  's/m': 'siemens per meter',
  'f/m': 'farad per meter',
  'h/m': 'henry per meter',
  'ohm*m': 'ohm meter',
  'omega*m': 'ohm meter',
  '1/k': 'inverse kelvin',
  'k^-1': 'inverse kelvin',
  '1/m': 'inverse meter',
  'm^-1': 'inverse meter',
  '1/cm': 'inverse centimeter',
  'cm^-1': 'inverse centimeter',
  '1/s': 'hertz',
  's^-1': 'hertz',
  'fm': 'femtometer',
  'nm': 'nanometer',
  'mm': 'millimeter',
  'cm': 'centimeter',
  'nk': 'nanokelvin',
  'mk': 'millikelvin',
  'db': 'dimensionless',
  'dbc': 'dimensionless',
  'dbm': 'dimensionless',
  '\\aa': 'angstrom'
};

export function cleanLatexUnitString(raw: string): string {
  return raw
    .replace(/^\$+|\$+$/g, '')
    .replace(/\\(?:mathrm|text|textrm|mathsf|unit|si)\{([^}]*)\}/g, '$1')
    .replace(/\\sqrt\{m\}/gi, 'sqrt(m)')
    .replace(/\\Omega/g, 'ohm')
    .replace(/\\mu\s*/g, 'u')
    .replace(/\\cdot|\\times|·/g, '*')
    .replace(/\\,/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\s*\*\s*/g, '*')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Resolve an arbitrary scientific unit string (e.g. `\mathrm{W/(m\cdot K)}`,
 * `MPa*m^0.5`, `kg m^-3`, `MN*m/kg`, `%`) into a `Unit` or compound `Dimension`.
 */
export function resolveUnitExpression(
  rawUnit: string,
  scales: LearnedScales = DEFINITIONAL_ONLY
): { unit: Unit | null; dimension: Dimension | null; scaleToSI: number | null } {
  const cleaned = cleanLatexUnitString(rawUnit);
  if (cleaned.length === 0) return { unit: null, dimension: null, scaleToSI: null };

  if (/^(?:1|dimensionless|unitless|db|dbc|dbm|-|—)$/i.test(cleaned)) {
    const u = unitFor('dimensionless');
    return { unit: u, dimension: DIMENSIONLESS, scaleToSI: 1 };
  }
  if (/^fm$/i.test(cleaned)) {
    const m = unitFor('meter');
    return { unit: m, dimension: m!.dimension, scaleToSI: 1e-15 };
  }
  if (/^nk$/i.test(cleaned)) {
    const k = unitFor('kelvin');
    return { unit: k, dimension: k!.dimension, scaleToSI: 1e-9 };
  }
  if (/^(?:\\aa|angstrom)$/i.test(cleaned)) {
    const u = unitFor('angstrom');
    return { unit: u, dimension: u?.dimension ?? null, scaleToSI: 1e-10 };
  }

  const direct = unitFor(cleaned) ?? unitFor(cleaned.replace(/\*/g, ' '));
  if (direct !== null) {
    const base = inBaseUnits({ value: rational(1), unit: direct }, scales);
    return {
      unit: direct,
      dimension: direct.dimension,
      scaleToSI: base !== null ? base.numerator / base.denominator : null
    };
  }

  const compactKey = cleaned.toLowerCase().replace(/\s+/g, '*');
  const mappedName = COMPOUND_UNIT_SHORTHANDS[compactKey] ?? COMPOUND_UNIT_SHORTHANDS[cleaned.toLowerCase()];
  if (mappedName !== undefined) {
    if (mappedName === 'megajoule per kilogram') {
      // Specific stiffness E / rho in MN*m/kg = 10^6 m^2/s^2
      const dim = dimDiv(unitFor('joule')!.dimension, unitFor('kilogram')!.dimension);
      return { unit: null, dimension: dim, scaleToSI: 1e6 };
    }
    if (mappedName === 'gram per cubic centimeter') {
      return { unit: null, dimension: unitFor('kilogram per cubic meter')!.dimension, scaleToSI: 1000 };
    }
    const u = unitFor(mappedName);
    if (u !== null) {
      const base = inBaseUnits({ value: rational(1), unit: u }, scales);
      return {
        unit: u,
        dimension: u.dimension,
        scaleToSI: base !== null ? base.numerator / base.denominator : null
      };
    }
  }

  // Fallback algebraic unit-product/quotient parser: e.g. "N*m/kg", "J/(mol*K)", "kg*m/s^2"
  const slashParts = splitTopLevel(cleaned, '/');
  if (slashParts.length >= 1 && slashParts.length <= 2) {
    const numParsed = parseUnitProduct(slashParts[0], scales);
    if (numParsed !== null) {
      if (slashParts.length === 1) {
        return { unit: null, dimension: numParsed.dimension, scaleToSI: numParsed.scale };
      }
      const denStr = slashParts[1].replace(/^\((.*)\)$/, '$1');
      const denParsed = parseUnitProduct(denStr, scales);
      if (denParsed !== null) {
        return {
          unit: null,
          dimension: dimDiv(numParsed.dimension, denParsed.dimension),
          scaleToSI:
            numParsed.scale !== null && denParsed.scale !== null && denParsed.scale !== 0
              ? numParsed.scale / denParsed.scale
              : null
        };
      }
    }
  }

  return { unit: null, dimension: null, scaleToSI: null };
}

function parseUnitProduct(
  expr: string,
  scales: LearnedScales
): { dimension: Dimension; scale: number | null } | null {
  const tokens = expr
    .replace(/^\((.*)\)$/, '$1')
    .split(/[*·\s]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return null;
  let dim = DIMENSIONLESS;
  let scale: number | null = 1;
  for (const tok of tokens) {
    const m = /^([A-Za-zμµΩ%]+)(?:\^([+-]?\d+(?:\.\d+)?|\([+-]?\d+\/\d+\)))?$/.exec(tok);
    if (m === null) return null;
    const baseSym = m[1] === 'MN' ? 'meganewton' : m[1];
    let u = unitFor(baseSym);
    let tokScale: number | null = null;
    if (baseSym === 'meganewton') {
      u = unitFor('newton');
      tokScale = 1e6;
    } else if (u !== null) {
      const b = inBaseUnits({ value: rational(1), unit: u }, scales);
      tokScale = b !== null ? b.numerator / b.denominator : null;
    }
    if (u === null) return null;
    let expRat = rational(1, 1);
    if (m[2] !== undefined) {
      const rawExp = m[2].replace(/^\(|\)$/g, '');
      if (rawExp.includes('/')) {
        const [p, q] = rawExp.split('/').map(Number);
        if (!Number.isInteger(p) || !Number.isInteger(q) || q === 0) return null;
        expRat = rational(p, q);
      } else if (rawExp === '0.5') {
        expRat = rational(1, 2);
      } else if (rawExp === '-0.5') {
        expRat = rational(-1, 2);
      } else {
        const n = Number(rawExp);
        if (!Number.isInteger(n)) return null;
        expRat = rational(n, 1);
      }
    }
    dim = dimMul(dim, dimPow(u.dimension, expRat));
    if (scale !== null && tokScale !== null) {
      scale *= tokScale ** (expRat.numerator / expRat.denominator);
    } else {
      scale = null;
    }
  }
  return { dimension: dim, scale };
}

function splitTopLevel(input: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '(' || ch === '{' || ch === '[') depth += 1;
    else if (ch === ')' || ch === '}' || ch === ']') depth = Math.max(0, depth - 1);
    if (depth === 0 && ch === sep) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim().length > 0) out.push(cur.trim());
  return out;
}

// ── Section Classifier & Splitter ──────────────────────────────────────────

function classifySectionHeading(heading: string): ManuscriptSectionKind {
  const h = heading.toLowerCase();
  if (/\babstract\b/.test(h)) return 'abstract';
  if (/\b(?:references?|bibliography|literature cited)\b/.test(h)) return 'references';
  if (/\b(?:conclusions?|summary|closing|concluding)\b/.test(h)) return 'conclusion';
  if (/\b(?:results?|measurements?|characterization|evaluation|benchmarks?|data)\b/.test(h)) return 'results';
  if (/\b(?:discussions?|analysis|limitations?)\b/.test(h)) return 'discussion';
  if (/\b(?:introduction|background|overview)\b/.test(h)) return 'introduction';
  if (/\b(?:methods?|methodology|governing|models?|theory|experimental|materials and methods|regimes?|apparatus)\b/.test(h)) {
    return 'methods';
  }
  return 'body';
}

// ── Algebraic Equation AST Parser ──────────────────────────────────────────

type EqToken =
  | { kind: 'num'; text: string; value: number }
  | { kind: 'sym'; name: string }
  | { kind: 'op'; op: '+' | '-' | '*' | '/' | '^' }
  | { kind: 'lparen' }
  | { kind: 'rparen' }
  | { kind: 'func'; fn: 'exp' | 'ln' | 'log' | 'sin' | 'cos' | 'tan' | 'tanh' }
  | { kind: 'frac' }
  | { kind: 'sqrt' }
  | { kind: 'deriv'; order: number; wrt: string | 'spatial-nabla'; exprTokens?: EqToken[] };

/**
 * Expand LaTeX structural macros (`\frac{A}{B}`, `\sqrt{A}`, derivatives
 * `\frac{\partial^2 T}{\partial x^2}`, `\nabla^2 T`) into parenthesized infix
 * notation so recursive-descent parsing handles arbitrary nesting cleanly.
 */
function preprocessLatexMath(raw: string): string {
  let s = raw
    .trim()
    .replace(/\\begin\{(?:aligned|split|cases|array)\}(?:\{[^}]*\})?/g, ' ')
    .replace(/\\end\{(?:aligned|split|cases|array)\}/g, ' ')
    .replace(/\\begin\{(?:pmatrix|bmatrix|vmatrix|matrix)\}/g, '(')
    .replace(/\\end\{(?:pmatrix|bmatrix|vmatrix|matrix)\}/g, ')')
    .replace(/\\left\s*([([{|])/g, '(')
    .replace(/\\right\s*([)\]}|])/g, ')')
    .replace(/\\(?:big|Big|bigg|Bigg)[lrm]?\s*/g, ' ')
    .replace(/\\(?:text|mathrm)\{(?:-\s*|eV|keV|MeV|GeV|TeV|fm|nm|um|mm|cm|km|nK|mK|uK|dB|dBc|dBm|yr|Hz|kHz|MHz|GHz|kg|Pa|GPa|MPa|kPa)\}/g, ' ')
    .replace(/\\(?:mathbb\{[EP]\}|mathcal\{O\})\s*/g, ' ');

  // Strip \underbrace{A}_{B} -> A and \overbrace{A}^{B} -> A before subscript/superscript normalization
  s = replaceMacro1(s, '\\underbrace', (a) => `(${a})`);
  s = replaceMacro1(s, '\\overbrace', (a) => `(${a})`);

  // Strip decorative non-algebraic superscripts BEFORE \mathrm/\text stripping
  s = s
    .replace(/\^\s*\{\s*(?:\\star|\\dagger|\\prime|\\top|\\mathsf\{T\}|\\mathrm\{[^}]*\}|\\text\{[^}]*\}|\([A-Za-z0-9]+\)|\*)\s*\}/g, '')
    .replace(/\^\s*(?:\\star|\\dagger|\\prime|\\top|\*)/g, '');

  // Normalize subscripts BEFORE stripping \min/\max/\pm/\mathrm
  s = s
    .replace(/_\\pm\b/g, '_pm')
    .replace(/_\\mp\b/g, '_mp')
    .replace(/_\\uparrow\b/g, '_up')
    .replace(/_\\downarrow\b/g, '_down')
    .replace(/_-/g, '_minus');
  s = replaceMacro1(s, '_', (sub) => {
    const cleanSub = sub
      .replace(/\\(?:mathrm|mathit|mathbf|mathsf|mathcal|text)\{([^}]*)\}/g, '$1')
      .replace(/\\([A-Za-z]+)/g, '$1')
      .replace(/[^A-Za-z0-9+-]/g, '');
    return cleanSub.length > 0 ? `_${cleanSub}` : '';
  });
  s = s.replace(/_\\([A-Za-z]+)/g, '_$1');

  s = s
    .replace(/\\(?:mathrm|mathit|mathbf|mathsf|mathcal|mathbb|operatorname|text)\{([^}]*)\}/g, '$1')
    .replace(/\\(?:boldsymbol|vec|hat|bar|tilde|dot|ddot|overline|underline)\{([^}]*)\}/g, '$1')
    .replace(/\\cdot|\\times/g, ' * ')
    .replace(/\\(?:quad|qquad|,|;|!|~)/g, ' ')
    .replace(/\\(?:sum|prod|int|oint|min|max|sup|inf|det|tr|arg|lim|diag)\b/g, ' ')
    .replace(/\\(exp|ln|log|sin|cos|tan|tanh)(?![A-Za-z])(?:_\{[^}]+\}|_[A-Za-z0-9]+)?/g, ' \\$1 ')
    .replace(/\\(?:in|notin|subset|subseteq|supset|gg|ll|le|ge|leq|geq|neq|approx|equiv|propto|sim|simeq|cong|to|mapsto|rightarrow|Rightarrow|leftrightarrow|implies|iff|forall|exists|dots|cdots|ldots|vdots|otimes|oplus|pm|mp|top|bot|star|dagger|prime|setminus|uparrow|downarrow|mathsf\{T\})\b/g, ' ')
    .replace(/\\label\{[^}]*\}/g, '')
    .replace(/&/g, ' ');

  // Convert \frac{\partial^n Y}{\partial x^n} or \frac{d^n Y}{d x^n} into __DERIV__(order, wrt, Y)
  s = s.replace(
    /\\frac\{\s*(?:\\partial|d)(?:\^\{?(\d+)\}?)?\s*([A-Za-z\\][A-Za-z0-9_\\]*)\s*\}\{\s*(?:\\partial|d)\s*([A-Za-z\\][A-Za-z0-9_\\]*)(?:\^\{?(\d+)\}?)?\s*\}/g,
    (_m, o1: string | undefined, target: string, wrt: string, o2: string | undefined) => {
      const order = Number(o1 ?? o2 ?? '1') || 1;
      return ` __DERIV_${order}_${normalizeSymbolToken(wrt)}__(${target}) `;
    }
  );

  // Inline ordinary derivative dY/dx -> __DERIV_1_x__(Y)
  s = s.replace(
    /\bd([A-Z][A-Za-z0-9_]*)\s*\/\s*d([a-z][A-Za-z0-9_]*)\b/g,
    (_m, target: string, wrt: string) => ` __DERIV_1_${normalizeSymbolToken(wrt)}__(${target}) `
  );

  // Operator-form derivative \frac{\partial}{\partial x} Y
  s = s.replace(
    /\\frac\{\s*(?:\\partial|d)(?:\^\{?(\d+)\}?)?\s*\}\{\s*(?:\\partial|d)\s*([A-Za-z\\][A-Za-z0-9_\\]*)(?:\^\{?(\d+)\}?)?\s*\}\s*([A-Za-z\\][A-Za-z0-9_\\]*|\([^)]+\))/g,
    (_m, o1: string | undefined, wrt: string, o2: string | undefined, target: string) => {
      const order = Number(o1 ?? o2 ?? '1') || 1;
      return ` __DERIV_${order}_${normalizeSymbolToken(wrt)}__(${target}) `;
    }
  );

  // \nabla^2 Y and \nabla Y
  s = s.replace(/\\nabla\^\{?2\}?\s*([A-Za-z\\][A-Za-z0-9_\\]*|\([^)]+\))/g, ' __DERIV_2_spatial-nabla__($1) ');
  s = s.replace(/\\nabla(?:\s*\\cdot)?\s*([A-Za-z\\][A-Za-z0-9_\\]*|\([^)]+\))/g, ' __DERIV_1_spatial-nabla__($1) ');

  // Iteratively expand \frac{A}{B}, \dfrac{A}{B}, \tfrac{A}{B}, \binom{A}{B} and \sqrt{A}
  for (let pass = 0; pass < 8; pass += 1) {
    const nextFrac = replaceMacro2(s, '\\frac', (a, b) => `((${a})/(${b}))`);
    const nextDfrac = replaceMacro2(nextFrac, '\\dfrac', (a, b) => `((${a})/(${b}))`);
    const nextTfrac = replaceMacro2(nextDfrac, '\\tfrac', (a, b) => `((${a})/(${b}))`);
    const nextBinom = replaceMacro2(nextTfrac, '\\binom', (a, b) => `((${a})/(${b}))`);
    const nextSqrt = replaceMacro1(nextBinom, '\\sqrt', (a) => `(__SQRT__(${a}))`);
    if (nextSqrt === s) break;
    s = nextSqrt;
  }

  // Convert e^{...} -> \exp(...)
  s = replaceMacro1(s, 'e^', (a) => `\\exp(${a})`);
  s = replaceBracesWithParens(s);
  return s;
}

function readBalancedBraces(src: string, openIdx: number): { content: string; endIdx: number } | null {
  if (src[openIdx] !== '{') return null;
  let depth = 0;
  for (let i = openIdx; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return { content: src.slice(openIdx + 1, i), endIdx: i };
      }
    }
  }
  return null;
}

function replaceMacro1(src: string, macro: string, fn: (arg: string) => string): string {
  let out = '';
  let idx = 0;
  while (idx < src.length) {
    const hit = src.indexOf(macro, idx);
    if (hit === -1) {
      out += src.slice(idx);
      break;
    }
    out += src.slice(idx, hit);
    let p = hit + macro.length;
    while (p < src.length && /\s/.test(src[p])) p += 1;
    const b1 = readBalancedBraces(src, p);
    if (b1 === null) {
      out += macro;
      idx = hit + macro.length;
      continue;
    }
    out += fn(b1.content);
    idx = b1.endIdx + 1;
  }
  return out;
}

function replaceMacro2(src: string, macro: string, fn: (a: string, b: string) => string): string {
  let out = '';
  let idx = 0;
  while (idx < src.length) {
    const hit = src.indexOf(macro, idx);
    if (hit === -1) {
      out += src.slice(idx);
      break;
    }
    out += src.slice(idx, hit);
    let p = hit + macro.length;
    while (p < src.length && /\s/.test(src[p])) p += 1;
    const b1 = readBalancedBraces(src, p);
    if (b1 === null) {
      out += macro;
      idx = hit + macro.length;
      continue;
    }
    p = b1.endIdx + 1;
    while (p < src.length && /\s/.test(src[p])) p += 1;
    const b2 = readBalancedBraces(src, p);
    if (b2 === null) {
      out += src.slice(hit, b1.endIdx + 1);
      idx = b1.endIdx + 1;
      continue;
    }
    out += fn(b1.content, b2.content);
    idx = b2.endIdx + 1;
  }
  return out;
}

function replaceBracesWithParens(src: string): string {
  return src.replace(/\{/g, '(').replace(/\}/g, ')');
}

const FUNC_NAMES = new Set(['exp', 'ln', 'log', 'sin', 'cos', 'tan', 'tanh']);
const DIMENSIONLESS_CONST_SYMBOLS = new Set(['pi', '\\pi']);
const IGNORED_MATH_IDENTIFIERS = new Set([
  'in', 'notin', 'gg', 'll', 'le', 'ge', 'leq', 'geq', 'neq', 'approx', 'equiv', 'propto',
  'sim', 'simeq', 'cong', 'to', 'mapsto', 'rightarrow', 'Rightarrow', 'leftrightarrow', 'implies', 'iff',
  'forall', 'exists', 'dots', 'cdots', 'ldots', 'vdots', 'sum', 'prod', 'int', 'oint',
  'min', 'max', 'sup', 'inf', 'det', 'tr', 'arg', 'lim', 'bulk', 'eff', 'diag',
  'mathrm', 'mathbf', 'mathsf', 'mathcal', 'mathbb', 'operatorname', 'text',
  'begin', 'end', 'aligned', 'split', 'cases', 'pmatrix', 'bmatrix', 'tfrac', 'dfrac', 'binom', 'tbinom', 'dbinom',
  'star', 'dagger', 'prime', 'setminus', 'uparrow', 'downarrow', 'top', 'bot',
  'cycle', 'Hz', 'kHz', 'MHz', 'GHz', 'eV', 'keV', 'MeV', 'GeV', 'TeV',
  'fm', 'nm', 'um', 'mm', 'cm', 'km', 'nK', 'mK', 'uK', 'dB', 'dBc', 'dBm', 'yr', 'kg', 'Pa', 'GPa', 'MPa', 'kPa',
  'Delta', 'nabla', 'partial', 'mathsfT'
]);

function tokenizeMathExpr(preprocessed: string): EqToken[] {
  const rawTokens: EqToken[] = [];
  let i = 0;
  while (i < preprocessed.length) {
    const ch = preprocessed[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '(' || ch === '[') {
      rawTokens.push({ kind: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')' || ch === ']') {
      rawTokens.push({ kind: 'rparen' });
      i += 1;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      rawTokens.push({ kind: 'op', op: ch });
      i += 1;
      continue;
    }
    const numMatch = /^(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?/i.exec(preprocessed.slice(i));
    if (numMatch !== null) {
      rawTokens.push({ kind: 'num', text: numMatch[0], value: Number(numMatch[0]) });
      i += numMatch[0].length;
      continue;
    }
    const derivMatch = /^__DERIV_(\d+)_([A-Za-z0-9_-]+)__/.exec(preprocessed.slice(i));
    if (derivMatch !== null) {
      rawTokens.push({ kind: 'deriv', order: Number(derivMatch[1]), wrt: derivMatch[2] });
      i += derivMatch[0].length;
      continue;
    }
    if (preprocessed.startsWith('__SQRT__', i)) {
      rawTokens.push({ kind: 'sqrt' });
      i += '__SQRT__'.length;
      continue;
    }
    const symMatch = /^(?:\\Delta\s*[A-Za-z][A-Za-z0-9_]*|\\[A-Za-z]+(?:_[A-Za-z0-9]+)?|[A-Za-z][A-Za-z0-9_]*)/.exec(
      preprocessed.slice(i)
    );
    if (symMatch !== null) {
      const rawSym = symMatch[0];
      const cleanName = normalizeSymbolToken(rawSym);
      if (FUNC_NAMES.has(cleanName)) {
        rawTokens.push({ kind: 'func', fn: cleanName as 'exp' });
      } else if (DIMENSIONLESS_CONST_SYMBOLS.has(cleanName) || DIMENSIONLESS_CONST_SYMBOLS.has(rawSym)) {
        rawTokens.push({ kind: 'num', text: 'pi', value: Math.PI });
      } else if (
        !IGNORED_MATH_IDENTIFIERS.has(cleanName) &&
        (!cleanName.includes('_') || !IGNORED_MATH_IDENTIFIERS.has(cleanName.replace(/_.*$/, '')) || cleanName.startsWith('Delta_'))
      ) {
        rawTokens.push({ kind: 'sym', name: cleanName });
      }
      i += rawSym.length;
      continue;
    }
    i += 1;
  }

  // Insert implicit '*' between adjacent primary atoms: e.g. `m a`, `2 pi r`, `) (`
  const out: EqToken[] = [];
  const endsAtom = (t: EqToken): boolean => t.kind === 'num' || t.kind === 'sym' || t.kind === 'rparen';
  const startsAtom = (t: EqToken): boolean =>
    t.kind === 'num' || t.kind === 'sym' || t.kind === 'lparen' || t.kind === 'func' || t.kind === 'sqrt' || t.kind === 'deriv';
  for (let k = 0; k < rawTokens.length; k += 1) {
    const cur = rawTokens[k];
    if (out.length > 0 && endsAtom(out[out.length - 1]) && startsAtom(cur)) {
      out.push({ kind: 'op', op: '*' });
    }
    out.push(cur);
  }
  return out;
}

export function parseMathExpressionAst(rawExpr: string): EqAstNode | null {
  const pre = preprocessLatexMath(rawExpr);
  const tokens = tokenizeMathExpr(pre);
  if (tokens.length === 0) return null;
  let pos = 0;

  const peek = (): EqToken | undefined => tokens[pos];
  const consume = (): EqToken | undefined => {
    const t = tokens[pos];
    pos += 1;
    return t;
  };

  const parseAddSub = (): EqAstNode | null => {
    let left = parseMulDiv();
    if (left === null) return null;
    while (pos < tokens.length) {
      const t = peek();
      if (t?.kind === 'op' && (t.op === '+' || t.op === '-')) {
        consume();
        const right = parseMulDiv();
        if (right === null) return null;
        left = t.op === '+' ? { kind: 'add', left, right } : { kind: 'sub', left, right };
      } else {
        break;
      }
    }
    return left;
  };

  const parseMulDiv = (): EqAstNode | null => {
    let left = parseUnary();
    if (left === null) return null;
    while (pos < tokens.length) {
      const t = peek();
      if (t?.kind === 'op' && (t.op === '*' || t.op === '/')) {
        consume();
        const right = parseUnary();
        if (right === null) return null;
        left = t.op === '*' ? { kind: 'mul', left, right } : { kind: 'div', left, right };
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): EqAstNode | null => {
    const t = peek();
    if (t?.kind === 'op' && (t.op === '+' || t.op === '-')) {
      consume();
      const inner = parseUnary();
      if (inner === null) return null;
      return inner;
    }
    return parsePower();
  };

  const parsePower = (): EqAstNode | null => {
    const base = parsePrimary();
    if (base === null) return null;
    const t = peek();
    if (t?.kind === 'op' && t.op === '^') {
      consume();
      // Check for signed exponent ^-2 or ^(1/2)
      let sign = 1;
      if (peek()?.kind === 'op' && (peek() as { kind: 'op'; op: string }).op === '-') {
        consume();
        sign = -1;
      }
      const expNode = parsePrimary();
      if (expNode === null) return null;
      const rat = evalConstantRational(expNode);
      if (rat !== null) {
        return { kind: 'pow', base, exponent: rational(sign * rat.numerator, rat.denominator) };
      }
      return { kind: 'pow', base, exponent: rational(1, 1), nonNumericExp: expNode };
    }
    return base;
  };

  const parsePrimary = (): EqAstNode | null => {
    const t = peek();
    if (t === undefined) return null;
    if (t.kind === 'num') {
      consume();
      return { kind: 'number', text: t.text, value: t.value };
    }
    if (t.kind === 'sym') {
      consume();
      return { kind: 'symbol', name: t.name };
    }
    if (t.kind === 'lparen') {
      consume();
      const inner = parseAddSub();
      if (inner === null) return null;
      if (peek()?.kind === 'rparen') consume();
      return inner;
    }
    if (t.kind === 'sqrt') {
      consume();
      const arg = parsePrimary();
      if (arg === null) return null;
      return { kind: 'pow', base: arg, exponent: rational(1, 2) };
    }
    if (t.kind === 'deriv') {
      consume();
      const arg = parsePrimary();
      if (arg === null) return null;
      return { kind: 'derivative', order: t.order, wrt: t.wrt, expr: arg };
    }
    if (t.kind === 'func') {
      consume();
      const arg = parsePrimary();
      if (arg === null) return null;
      return { kind: 'func', fn: t.fn, arg };
    }
    return null;
  };

  const root = parseAddSub();
  return root;
}

function evalConstantRational(node: EqAstNode): Rational | null {
  if (node.kind === 'number') {
    return exactRationalFromNumber(node.value);
  }
  if (node.kind === 'div') {
    const l = evalConstantRational(node.left);
    const r = evalConstantRational(node.right);
    if (l !== null && r !== null && l.denominator === 1 && r.denominator === 1 && r.numerator !== 0) {
      return rational(l.numerator, r.numerator);
    }
  }
  return null;
}

function collectAstSymbols(node: EqAstNode, acc: Set<string>): void {
  switch (node.kind) {
    case 'number':
      return;
    case 'symbol':
      acc.add(node.name);
      return;
    case 'add':
    case 'sub':
    case 'mul':
    case 'div':
      collectAstSymbols(node.left, acc);
      collectAstSymbols(node.right, acc);
      return;
    case 'pow':
      collectAstSymbols(node.base, acc);
      if (node.nonNumericExp !== undefined) collectAstSymbols(node.nonNumericExp, acc);
      return;
    case 'func':
      collectAstSymbols(node.arg, acc);
      return;
    case 'derivative':
      collectAstSymbols(node.expr, acc);
      if (node.wrt !== 'spatial-nabla') acc.add(node.wrt);
      return;
  }
}

// ── Main Manuscript Parser ─────────────────────────────────────────────────

export function parseScientificManuscript(
  rawText: string,
  options: { scales?: LearnedScales } = {}
): ParsedManuscript {
  const scales = options.scales ?? DEFINITIONAL_ONLY;
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n');

  // 1. Title & Abstract + Section Segmentation
  let title = 'Untitled Manuscript';
  let titleLine = 1;
  let abstractText = '';
  let abstractLine: number | null = null;

  // Support multi-line balanced-brace \title{...} (with nested \textbf{...}, \texorpdfstring{...}{...})
  const rawJoined = rawLines.join('\n');
  const titleCmdIdx = rawJoined.indexOf('\\title{');
  if (titleCmdIdx !== -1) {
    const braceStart = titleCmdIdx + '\\title'.length;
    const balanced = readBalancedBraces(rawJoined, braceStart);
    if (balanced !== null) {
      let cleanedTitle = balanced.content;
      cleanedTitle = replaceMacro2(cleanedTitle, '\\texorpdfstring', (a) => a);
      for (let pass = 0; pass < 3; pass += 1) {
        cleanedTitle = replaceMacro1(cleanedTitle, '\\textbf', (a) => a);
        cleanedTitle = replaceMacro1(cleanedTitle, '\\emph', (a) => a);
        cleanedTitle = replaceMacro1(cleanedTitle, '\\textit', (a) => a);
        cleanedTitle = replaceMacro1(cleanedTitle, '\\textrm', (a) => a);
      }
      cleanedTitle = cleanedTitle
        .replace(/\\(?:textbf|emph|textit|large|Large|LARGE|bfseries)\b\s*/g, '')
        .replace(/\\\\/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleanedTitle.length > 0) {
        title = cleanedTitle;
        titleLine = rawJoined.slice(0, titleCmdIdx).split('\n').length;
      }
    }
  }

  const sections: ParsedSection[] = [];
  let currentHeading = 'Preamble';
  let currentKind: ManuscriptSectionKind = 'body';
  let currentStart = 1;
  let currentLines: ParsedLine[] = [];
  let inLatexAbstract = false;
  let latexAbstractLines: string[] = [];

  const flushSection = (endLine: number): void => {
    const joined = currentLines.map((l) => l.text).join('\n').trim();
    if (joined.length > 0 || currentHeading !== 'Preamble') {
      sections.push({
        heading: currentHeading,
        kind: currentKind,
        startLine: currentStart,
        endLine,
        text: joined,
        lines: [...currentLines]
      });
      if (currentKind === 'abstract' && abstractText.length === 0) {
        abstractText = joined;
        abstractLine = currentStart;
      }
    }
    currentLines = [];
  };

  for (let idx = 0; idx < rawLines.length; idx += 1) {
    const lineNo = idx + 1;
    const line = rawLines[idx];
    const trimmed = line.trim();

    const latexTitle = /\\title\{([^}]+)\}/.exec(trimmed);
    if (latexTitle !== null) {
      if (title === 'Untitled Manuscript') {
        title = latexTitle[1].trim();
        titleLine = lineNo;
      }
      continue;
    }
    if (title === 'Untitled Manuscript' && /^#\s+(.+)$/.test(trimmed)) {
      title = trimmed.replace(/^#\s+/, '').trim();
      titleLine = lineNo;
      continue;
    }

    if (/\\begin\{abstract\}/i.test(trimmed)) {
      flushSection(Math.max(1, lineNo - 1));
      inLatexAbstract = true;
      abstractLine = lineNo;
      latexAbstractLines = [];
      const after = trimmed.replace(/.*\\begin\{abstract\}/i, '').trim();
      if (after.length > 0 && !/\\end\{abstract\}/i.test(after)) latexAbstractLines.push(after);
      continue;
    }
    if (inLatexAbstract) {
      if (/\\end\{abstract\}/i.test(trimmed)) {
        const before = trimmed.replace(/\\end\{abstract\}.*/i, '').trim();
        if (before.length > 0) latexAbstractLines.push(before);
        inLatexAbstract = false;
        abstractText = latexAbstractLines.join(' ').trim();
        sections.push({
          heading: 'Abstract',
          kind: 'abstract',
          startLine: abstractLine ?? lineNo,
          endLine: lineNo,
          text: abstractText,
          lines: [{ line: abstractLine ?? lineNo, text: abstractText }]
        });
        currentHeading = 'Body';
        currentKind = 'body';
        currentStart = lineNo + 1;
        continue;
      }
      latexAbstractLines.push(trimmed);
      continue;
    }

    const latexSec = /^\\(?:sub)*section\*?\{([^}]+)\}/.exec(trimmed);
    const mdSec = /^(?:##+|#{1,3})\s+(.+)$/.exec(trimmed);
    const boldAbstract = /^\*\*Abstract[:.]?\*\*\s*(.*)$/i.exec(trimmed);
    const numberedPlainSec =
      /^(?:(?:\d+(?:\.\d+)*|[IVX]+)[.)]\s+)?(Abstract|Introduction|Background|Methods|Methodology|Governing Equations[^:]*|Experimental[^:]*|Results(?: and Discussion)?|Discussion|Conclusion|Conclusions|References|Bibliography)\s*$/i.exec(
        trimmed
      );

    if (boldAbstract !== null) {
      flushSection(Math.max(1, lineNo - 1));
      currentHeading = 'Abstract';
      currentKind = 'abstract';
      currentStart = lineNo;
      if (boldAbstract[1].trim().length > 0) {
        currentLines.push({ line: lineNo, text: boldAbstract[1].trim() });
      }
      continue;
    }

    const matchedHeading = latexSec?.[1] ?? mdSec?.[1] ?? numberedPlainSec?.[1];
    if (matchedHeading !== undefined) {
      flushSection(Math.max(1, lineNo - 1));
      currentHeading = matchedHeading.trim();
      currentKind = classifySectionHeading(currentHeading);
      currentStart = lineNo;
      continue;
    }

    currentLines.push({ line: lineNo, text: line });
  }
  flushSection(rawLines.length);

  // 2. Symbol Nomenclature & Parameter Value Extraction (+ CODATA Fallback Map)
  const symbols = new Map<string, ParsedSymbolDef>();
  const symbolList: ParsedSymbolDef[] = [];
  const parameters = new Map<string, ParsedParameterValue>();
  const parameterList: ParsedParameterValue[] = [];

  // Seed universal unambiguous CODATA constants first (manuscript definitions override!)
  // Avoid auto-binding bare `c` when manuscript uses vector `\mathbf{c}` or function `c(0)`
  const hasVectorOrFnC = /\\(?:mathbf|vec|boldsymbol)\{c\}|\bc\s*\(/i.test(rawJoined);
  for (const c of CODATA_PHYSICAL_CONSTANTS) {
    const resolved = resolveUnitExpression(c.unit, scales);
    for (const sym of c.symbols) {
      const canon = normalizeSymbolToken(sym);
      // Only auto-seed standard multi-char or universal constant symbols (avoid overriding generic 'e', 'h', 'F', 'R' unless unambiguous)
      const allowedCodata = hasVectorOrFnC
        ? ['c_0', 'k_B', 'k_b', 'hbar', 'N_A', 'sigma_SB', 'sigma_B', 'varepsilon_0', 'mu_0', 'g_0']
        : ['c', 'c_0', 'k_B', 'k_b', 'hbar', 'N_A', 'sigma_SB', 'sigma_B', 'varepsilon_0', 'mu_0', 'g_0'];
      if (allowedCodata.includes(canon)) {
        symbols.set(canon, {
          symbol: sym,
          canonicalSymbol: canon,
          quantityName: c.name,
          unitRaw: c.unit,
          unit: resolved.unit,
          dimension: resolved.dimension,
          line: 0,
          source: 'codata'
        });
      }
    }
  }

  const registerSymbol = (rawSym: string, quantityName: string, rawUnit: string | null, line: number): void => {
    const canon = normalizeSymbolToken(rawSym);
    if (canon.length === 0 || /^\d/.test(canon)) return;
    const resolved = rawUnit !== null ? resolveUnitExpression(rawUnit, scales) : { unit: null, dimension: null, scaleToSI: null };
    const entry: ParsedSymbolDef = {
      symbol: rawSym.trim(),
      canonicalSymbol: canon,
      quantityName: quantityName.trim().toLowerCase(),
      unitRaw: rawUnit,
      unit: resolved.unit,
      dimension: resolved.dimension,
      line,
      source: 'manuscript'
    };
    symbols.set(canon, entry);
    symbolList.push(entry);
  };

  const registerDimensionlessIfUnset = (rawSym: string, quantityName: string, line: number): void => {
    const canon = normalizeSymbolToken(rawSym);
    if (
      canon.length === 0 ||
      /^\d/.test(canon) ||
      IGNORED_MATH_IDENTIFIERS.has(canon) ||
      FUNC_NAMES.has(canon) ||
      DIMENSIONLESS_CONST_SYMBOLS.has(canon) ||
      symbols.has(canon)
    ) {
      return;
    }
    registerSymbol(rawSym, quantityName, '1', line);
  };

  const registerDomainSymbols = (expr: string, quantityName: string, line: number): void => {
    let stripped = expr
      .replace(/\\(?:mathbf|boldsymbol|vec|hat|bar|tilde)\{([^}]*)\}/g, '$1')
      .trim();
    if (stripped.startsWith('(') && stripped.endsWith(')') && !/^[A-Za-z\\]/.test(stripped)) {
      stripped = stripped.slice(1, -1).trim();
    }
    for (const part of stripped.split(',')) {
      const tok = part.trim().replace(/\([^)]*\)$/, '').replace(/[()]/g, '').trim();
      if (/^[\\A-Za-z][A-Za-z0-9_\\{}^\s-]*$/.test(tok) && !/^\d+$/.test(tok)) {
        registerDimensionlessIfUnset(tok, quantityName, line);
      }
    }
  };

  // Detect natural/geometric/atomic units declared in manuscript (`G=c=1`, `c=\hbar=1`, `c = 1`)
  const isNaturalOrGeometricUnits =
    /(?:\bG\s*=\s*c\s*=\s*1\b|\bc\s*=\s*\\hbar\s*=\s*1\b|\\hbar\s*=\s*c\s*=\s*1\b|\bc\s*=\s*1\b|\bnatural units\b|\bgeometric units\b|\batomic units\b)/i.test(
      rawJoined
    );
  if (isNaturalOrGeometricUnits) {
    registerSymbol('c', 'dimensionless speed of light (natural/geometric units)', '1', 1);
    registerSymbol('\\hbar', 'dimensionless reduced planck constant (natural units)', '1', 1);
    registerSymbol('G', 'dimensionless gravitational constant (geometric units)', '1', 1);
  }
  if (/\\exp\s*\(\s*[+-]?\s*i\b|\be\^\{\s*[+-]?\s*i\b|\bi\\Omega|\bi\s*k_z|\bi\s*\\omega/i.test(rawJoined)) {
    registerDimensionlessIfUnset('i', 'imaginary unit', 1);
  }
  // Register spacetime metric coordinate differentials when metric line elements appear
  if (/\bds(?:_\{\\mathrm\{int\}\}|_int)?\^2\s*=/.test(rawJoined)) {
    for (const diffSym of ['ds', 'ds_int', 'dt', 'dr', 'dz', 'dtau', 'dOmega', 'd', 'r', 'r_s', 'tau', 'z', 'theta', 'phi', 'Omega', 'A', 'B']) {
      registerDimensionlessIfUnset(diffSym, 'spacetime metric coordinate/differential', 1);
    }
  }

  const DIMENSIONLESS_HEAD_NOUNS =
    /(?:^(?:dimensionless|unitless)\b|\b(?:dimensionless|unitless|integer|integers|count|counts|index|indices|ratio|ratios|fraction|fractions|factor|factors|weight|weights|probability|probabilities|entropy|residual|residuals|spin|spins|damping|coupling|fissility|deformation|redshift|coherence|selectivity|fidelity|invariant|order|degree|simplex|barycenter|quanta|number|numbers|step|steps|mode|modes|channel|channels|exponent|slope|contrast|leakage|drift|tolerance|purity|mixing|occupancy|occupation|multiplier|norm|scalar|parameter|parameters|metric|manifold|polynomial|amplitude|phase|wavefield|harmonics|coordinates)$)/i;
  const DIMENSIONLESS_PROSE_NOUNS =
    /\b(?:dimensionless|unitless|integer|integers|count|counts|index|indices|ratio|ratios|fraction|fractions|factor|factors|weight|weights|probability|probabilities|entropy|residual|residuals|spin|spins|damping|coupling|fissility|deformation|redshift|coherence|selectivity|fidelity|invariant|simplex|barycenter|quanta|number|numbers|mixing|occupancy|occupation|multiplier|norm|scalar)\b/i;

  for (const sec of sections) {
    if (sec.kind === 'references') continue;

    // Scan Markdown & LaTeX nomenclature tables (headers mentioning symbol/notation/variable)
    let inNomTabular = false;
    let nomBuf: ParsedLine[] = [];
    for (let li = 0; li < sec.lines.length; li += 1) {
      const { line, text } = sec.lines[li];
      const trimmed = text.trim();

      // Markdown nomenclature table
      if (trimmed.startsWith('|') && li + 1 < sec.lines.length && /^\|\s*[-:]+/.test(sec.lines[li + 1].text.trim())) {
        const headerCols = trimmed.replace(/^\||\|$/g, '').split('|').map((c) => c.trim().toLowerCase());
        const symCol = headerCols.findIndex((h) => /\b(?:symbol|notation|variable|parameter|sym)\b/.test(h));
        const descCol = headerCols.findIndex((h) => /\b(?:meaning|description|definition|quantity|name)\b/.test(h));
        const unitCol = headerCols.findIndex((h) => /\b(?:unit|units|si|dimension)\b/.test(h));
        if (symCol !== -1 && (descCol !== -1 || unitCol !== -1)) {
          let r = li + 2;
          while (r < sec.lines.length && sec.lines[r].text.trim().startsWith('|')) {
            const cols = sec.lines[r].text.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
            const symCell = (cols[symCol] ?? '').replace(/^\$+|\$+$/g, '').trim();
            const descCell = descCol !== -1 ? (cols[descCol] ?? '').trim() : symCell;
            const unitCell = unitCol !== -1 ? (cols[unitCol] ?? '').trim() : '';
            if (symCell.length > 0) {
              const descParen = /\(\s*([^()]+)\s*\)\s*$/.exec(descCell);
              const rawUnit = unitCell.length > 0 ? unitCell : descParen?.[1]?.trim() ?? '';
              if (rawUnit.length > 0 && resolveUnitExpression(rawUnit, scales).dimension !== null) {
                registerSymbol(symCell, descCell, rawUnit, sec.lines[r].line);
              } else if (rawUnit === '-' || rawUnit === '—' || rawUnit === '1' || DIMENSIONLESS_PROSE_NOUNS.test(descCell)) {
                registerDimensionlessIfUnset(symCell, descCell, sec.lines[r].line);
              }
            }
            r += 1;
          }
        }
      }

      // LaTeX nomenclature tabular
      if (/\\begin\{tabular\}\{[^}]*\}/.test(trimmed)) {
        inNomTabular = true;
        nomBuf = [];
        continue;
      }
      if (inNomTabular) {
        if (/\\end\{tabular\}/.test(trimmed)) {
          inNomTabular = false;
          const rows = nomBuf
            .map((l) => ({
              line: l.line,
              cols: l.text
                .replace(/\\(?:hline|toprule|midrule|bottomrule|cline\{[^}]*\})/g, '')
                .replace(/\\\\.*$/, '')
                .trim()
                .split('&')
                .map((c) => c.trim())
            }))
            .filter((r) => r.cols.length >= 2);
          if (rows.length >= 2) {
            const hdrs = rows[0].cols.map((c) => c.replace(/\\textbf\{([^}]*)\}/g, '$1').replace(/[$]/g, '').toLowerCase());
            const symCol = hdrs.findIndex((h) => /\b(?:symbol|notation|variable|parameter)\b/.test(h));
            const descCol = hdrs.findIndex((h) => /\b(?:meaning|description|definition|quantity|name)\b/.test(h));
            const unitCol = hdrs.findIndex((h) => /\b(?:unit|units|si|dimension)\b/.test(h));
            if (symCol !== -1 && (descCol !== -1 || unitCol !== -1)) {
              for (const row of rows.slice(1)) {
                const symCell = (row.cols[symCol] ?? '').replace(/^\$+|\$+$/g, '').trim();
                const descCell = descCol !== -1 ? (row.cols[descCol] ?? '').trim() : symCell;
                const unitCell = unitCol !== -1 ? (row.cols[unitCol] ?? '').trim() : '';
                if (symCell.length > 0) {
                  const descParen = /\(\s*([^()]+)\s*\)\s*$/.exec(descCell);
                  const rawUnit = unitCell.length > 0 ? unitCell : descParen?.[1]?.trim() ?? '';
                  if (rawUnit.length > 0 && resolveUnitExpression(rawUnit, scales).dimension !== null) {
                    registerSymbol(symCell, descCell, rawUnit, row.line);
                  } else if (rawUnit === '-' || rawUnit === '—' || rawUnit === '1' || DIMENSIONLESS_PROSE_NOUNS.test(descCell)) {
                    registerDimensionlessIfUnset(symCell, descCell, row.line);
                  }
                }
              }
            }
          }
          continue;
        }
        nomBuf.push({ line, text });
        continue;
      }

      // LaTeX \item[$sym$] description
      const itemSym = /\\item\s*\[\s*\$([^$]{1,40})\$\s*\]\s*(.+)$/.exec(trimmed);
      if (itemSym !== null) {
        const desc = itemSym[2].trim();
        const unitParen = /\(\s*(?:\$([^$]{1,40})\$|([^()]{1,32}))\s*\)/.exec(desc);
        const rawUnit = (unitParen?.[1] ?? unitParen?.[2] ?? '').trim();
        if (rawUnit.length > 0 && resolveUnitExpression(rawUnit, scales).dimension !== null) {
          registerSymbol(itemSym[1], desc, rawUnit, line);
        } else if (DIMENSIONLESS_PROSE_NOUNS.test(desc)) {
          registerDimensionlessIfUnset(itemSym[1], desc, line);
        }
      }

      // Pattern A: `$sym$ denote(s) / is (the) <quantity> (<unit>)` or `in <unit>`
      const symDefRegex =
        /\$([\\A-Za-z][A-Za-z0-9_\\{}^\s]*)\$\s+(?:denotes?|is(?:\s+the)?|represents?|be(?:\s+the)?)\s+([a-z][a-z0-9\s-]{1,42}?)\s*(?:\(\s*(?:\$([^$]{1,48})\$|([^()]{1,36}(?:\([^()]*\)[^()]*)*))\s*\)|\bin\s+\$?([A-Za-z0-9^/*·\\{}\s-]{1,32})\$?(?=[,.;)]|$))/gi;
      for (const m of text.matchAll(symDefRegex)) {
        registerSymbol(m[1], m[2], (m[3] ?? m[4] ?? m[5] ?? '').trim() || null, line);
      }

      // Pattern A2: `$sym$ denote(s)/is <dimensionless noun>` without explicit unit parenthetical
      const symDefDimlessRegex =
        /\$([\\A-Za-z][A-Za-z0-9_\\{}^\s]*(?:\([^)]*\))?)\$\s+(?:denotes?|is(?:\s+the)?|represents?|be(?:\s+the)?)\s+([^.;]{2,64})/gi;
      for (const m of text.matchAll(symDefDimlessRegex)) {
        if (DIMENSIONLESS_PROSE_NOUNS.test(m[2])) {
          registerDimensionlessIfUnset(m[1].replace(/\([^)]*\)$/, ''), m[2].slice(0, 48), line);
        }
      }

      // Pattern B: `<quantity> $sym$ (<unit>)` e.g. `thermal conductivity $\kappa$ ($\mathrm{W/(m\cdot K)}$)`
      const qtyBeforeSymRegex =
        /\b([a-z][a-z\s-]{2,36}?)\s+\$([\\A-Za-z][A-Za-z0-9_\\{}^\s]*)\$\s*\(\s*(?:\$([^$]{1,48})\$|([^()]{1,36}(?:\([^()]*\)[^()]*)*))\s*\)/gi;
      for (const m of text.matchAll(qtyBeforeSymRegex)) {
        const qtyPhrase = m[1].replace(/^(?:where|let|with|and|for|the|a|an)\s+/i, '').trim();
        registerSymbol(m[2], qtyPhrase, (m[3] ?? m[4] ?? '').trim(), line);
      }

      // Pattern B2: `<dimensionless head noun> $sym$` or `$sym = ...$` without unit parenthetical
      const qtyBeforeDimlessRegex =
        /\b([a-z][a-z0-9\s-]{2,42}?)\s+\$([\\A-Za-z][A-Za-z0-9_\\{}^]*(?:\([^)]*\))?)(?:\s*=[^$]{1,80})?\$/gi;
      for (const m of text.matchAll(qtyBeforeDimlessRegex)) {
        const qtyPhrase = m[1].replace(/^(?:where|let|with|and|for|the|a|an|each|every|all|any)\s+/i, '').trim();
        if (DIMENSIONLESS_HEAD_NOUNS.test(qtyPhrase)) {
          const cleanSym = m[2].replace(/\([^)]*\)$/, '').replace(/\^\{?-?\d+\}?$/, '');
          registerDimensionlessIfUnset(cleanSym, qtyPhrase, line);
        }
      }

      // Pattern C: Nomenclature bullet `- $q$: heat flux (W/m^2)`
      const bulletSymRegex =
        /^\s*[-*•]?\s*\$?([\\A-Za-z][A-Za-z0-9_\\{}]*)\$?\s*[:—-]\s*([a-z][a-z0-9\s-]{2,42}?)\s*\(\s*(?:\$([^$]{1,48})\$|([^()]{1,36}(?:\([^()]*\)[^()]*)*))\s*\)/i.exec(
          text
        );
      if (bulletSymRegex !== null) {
        registerSymbol(bulletSymRegex[1], bulletSymRegex[2], (bulletSymRegex[3] ?? bulletSymRegex[4] ?? '').trim(), line);
      }

      // Pattern D: Parameter numeric assignment (including chained `$E_h = m_e c^2 \alpha^2 = 27.21\text{ eV}$` and display equations)
      const paramAssignRegex =
        /(?:([a-z][a-z\s-]{2,32}?)\s+)?(?:\$|\b)([\\A-Za-z][A-Za-z0-9_\\{}^]*(?:\^\{?-?\d+\}?)?)\s*=\s*(?:[^=$\n]{1,64}=\s*)*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*(?:(?:\\pm|±)\s*\d+(?:\.\d+)?\s*)?(?:[~,]?\s*\\(?:text|mathrm|unit|si)\{([^}]*)\}((?:\^\{?[+-]?\d+\}?|[/*·\\A-Za-z0-9\s-])*)|([A-Za-z%\\][A-Za-z0-9^/*·\\{}\s-]{0,24}))?(?:\$|\b)(?:\s*([A-Za-z][A-Za-z0-9^/*·\\{}\s-]{0,18}))?/gi;
      for (const m of text.matchAll(paramAssignRegex)) {
        const precedingQty = m[1]?.replace(/^(?:with|at|for|and|where|number|of|a|an|the)\s+/gi, '').trim() ?? null;
        const rawSym = m[2].replace(/\^\{?-?\d+\}?$/, '');
        const canon = normalizeSymbolToken(rawSym);
        const val = Number(m[3]);
        if (!Number.isFinite(val)) continue;
        const inlineTextUnit = m[4] !== undefined ? `${m[4]}${m[5] ?? ''}`.trim() : '';
        const inlineUnit = inlineTextUnit.length > 0 ? inlineTextUnit : (m[6] ?? '').trim();
        const trailingUnit = (m[7] ?? '').trim();
        const candidateUnitStr = inlineUnit.length > 0 ? inlineUnit : trailingUnit;
        const resolved =
          candidateUnitStr.length > 0
            ? resolveUnitExpression(candidateUnitStr, scales)
            : { unit: null, dimension: DIMENSIONLESS, scaleToSI: 1 };
        const effectiveUnitRaw =
          resolved.dimension !== null && candidateUnitStr.length > 0 ? candidateUnitStr : inlineUnit.length > 0 ? inlineUnit : null;
        const valueSI =
          effectiveUnitRaw === null
            ? val
            : resolved.scaleToSI !== null
              ? val * resolved.scaleToSI
              : null;
        const pEntry: ParsedParameterValue = {
          symbol: rawSym,
          canonicalSymbol: canon,
          quantityName: precedingQty,
          rawValue: val,
          unitRaw: effectiveUnitRaw,
          unit: resolved.unit,
          valueSI,
          line,
          section: sec.heading
        };
        parameters.set(canon, pEntry);
        parameterList.push(pEntry);
        if (!symbols.has(canon)) {
          if (resolved.dimension !== null && effectiveUnitRaw !== null) {
            registerSymbol(rawSym, precedingQty ?? canon, effectiveUnitRaw, line);
          } else if (effectiveUnitRaw === null) {
            registerDimensionlessIfUnset(rawSym, precedingQty ?? 'dimensionless parameter', line);
          }
        }
      }

      // Pattern E: Dimensionless domain declarations (`\in \Delta^5`, `\in \mathbb{R}`, `\in [0,1]`, `\in \{...\}`, `\in \mathcal{G}`)
      const namedSetRegex = /([\\A-Za-z][A-Za-z0-9_\\{}^]*)\s*=\s*\\\{[^}]*\\\}/g;
      for (const sm of text.matchAll(namedSetRegex)) {
        registerDimensionlessIfUnset(sm[1], 'dimensionless discrete set', line);
      }
      const domainInRegex =
        /([\\A-Za-z][A-Za-z0-9_\\{}^]*(?:\([^)]*\))?(?:\s*=\s*[\\A-Za-z][A-Za-z0-9_\\{}^]*)?|\([\\A-Za-z0-9_\\{}^,\s]+\)|[\\A-Za-z][A-Za-z0-9_\\{}^]*\s*,\s*[\\A-Za-z][A-Za-z0-9_\\{}^]*)\s*\\in\s*(?:\\Delta\^\d+|\\mathbb\{[RCZNQ]\}(?:\^\{?[A-Za-z0-9+\-]+\}?)?|\\mathcal\{[A-Z]\}|S\^\d+|SO\(\d+\)|SU\(\d+\)|U\(\d+\)|\[[^\]]+\](?:\^\{?\d+\}?)?|\([^)]+\)|\\\{[^}]*\\\})/g;
      for (const m of text.matchAll(domainInRegex)) {
        for (const side of m[1].split('=')) {
          registerDomainSymbols(side, 'dimensionless domain variable', line);
        }
      }

      // Pattern F: Summation, product, quantifier, and range indices (`\sum_{k=1}^{M}`, `\sum_{k_z,\ell,m}`, `\prod_{q=2}^{N-1}`)
      for (const m of text.matchAll(/\\(?:sum|prod|min|max)_\{([^}]+)\}/g)) {
        const sub = m[1];
        if (!/[=<>\\le\\ge]/.test(sub)) {
          registerDomainSymbols(sub, 'summation/product dummy index', line);
        } else {
          for (const vm of sub.matchAll(/(?:^|[,\s<≤\\le]+|neq\s+)([\\A-Za-z][A-Za-z0-9_\\{}]*)(?=\s*(?:=|\\neq|\\in|<|>|\\le|\\ge|,|$))/g)) {
            registerDimensionlessIfUnset(vm[1], 'summation/product dummy index', line);
          }
        }
      }
      for (const m of text.matchAll(/\\(?:sum|prod|min|max)\^\{([\\A-Za-z][A-Za-z0-9_\\{}]*)(?:\s*-\s*\d+)?\}/g)) {
        registerDimensionlessIfUnset(m[1], 'summation upper bound', line);
      }
      for (const m of text.matchAll(/\\(?:forall|exists)\s+([\\A-Za-z][A-Za-z0-9_\\{}]*)/g)) {
        registerDimensionlessIfUnset(m[1], 'quantified index', line);
      }
      for (const m of text.matchAll(/\b([\\A-Za-z][A-Za-z0-9_\\{}]*)\s*=\s*-?\d+\s*,\s*(?:\\dots|\\cdots|\.\.\.)/g)) {
        registerDimensionlessIfUnset(m[1], 'discrete index', line);
      }
      // Dimensionless inequalities (`0 < \lambda < 1`, `\eta < 1`, `\lambda_{\mathrm{eff}} \le 0.994`)
      for (const m of text.matchAll(/\b([\\A-Za-z][A-Za-z0-9_\\{}]*)\s*(?:<|>|\\le|\\ge|\\leq|\\geq|\\ll|\\gg)\s*(?:-?\d+(?:\.\d+)?|[\\A-Za-z][A-Za-z0-9_\\{}]*)/g)) {
        if (/(?:<|>|\\le|\\ge|\\leq|\\geq)\s*1\b|0\s*<\s*[\\A-Za-z]/.test(m[0])) {
          registerDimensionlessIfUnset(m[1], 'dimensionless bounded parameter', line);
        }
      }
    }
  }

  // 3. Display & Inline Equation Extraction
  const equations: ParsedEquation[] = [];
  let eqCounter = 0;
  const pushEquation = (rawEq: string, line: number, sec: ParsedSection, label?: string): void => {
    const cleaned = rawEq
      .replace(/\\\\/g, ' ')
      .replace(/\\notag|\\nonumber/g, '')
      .trim();
    const eqParts = splitTopLevel(cleaned, '=');
    if (eqParts.length !== 2) return;
    const [lhsRaw, rhsRaw] = eqParts;
    // Skip pure single-number constant assignments (incl. +/- uncertainty & scientific notation), unit identities, set-membership, ranges, lists, comparisons, or vector tuples
    if (
      /^[+-]?\d+(?:\.\d+)?(?:\s*(?:\\pm|±)\s*\d+(?:\.\d+)?)?(?:(?:e[+-]?\d+)|(?:\s*(?:\\times|\\cdot)\s*10\^\{?[+-]?\d+\}?)|(?:\^\{?[+-]?\d+\}?))?(?:\s*[~,]?\s*(?:\\(?:text|mathrm|unit|si)\{[^}]*\}(?:\^\{?[+-]?\d+\}?)*|[A-Za-z%][A-Za-z0-9^/*·\s-]*))?%?$/i.test(
        rhsRaw.trim()
      ) ||
      /^\[[^\]]+\](?:\s*[~,]?\s*\\(?:text|mathrm|unit|si)\{[^}]*\})?$/.test(rhsRaw.trim()) ||
      /^(?:\\pm\s*)?\\\{[^}]*\\\}$/.test(rhsRaw.trim()) ||
      /^\([^)]*,[^)]*\)$/.test(rhsRaw.trim()) ||
      /^[+-]?\d+(?:\.\d+)?(?:\s*[\\cdot*+-]\s*\d+(?:\.\d+)?)*$/.test(lhsRaw.trim()) ||
      /\\mathrm\{Matter\}\s*=|\\mathrm\{Radiation\}|\\operatorname\{diag\}|\\%|\\in\b|\\dots|\\cdots|\\ldots|\.\.\.|\\ll\b|\\gg\b|\\setminus\b|\([^)]*,[^)]*\)\^|\\mathsf\{T\}|\\Delta\^\d|[<>]\s*-?\d/.test(cleaned) ||
      /^\d+(?:\.\d+)?\s*~?\s*\\(?:mathrm|text)\{(?:Hz|kHz|MHz|GHz|eV|K|m|s|kg|J|W|V|A|Pa)\}/.test(lhsRaw.trim())
    ) {
      return;
    }
    const lhsAst = parseMathExpressionAst(lhsRaw);
    const rhsAst = parseMathExpressionAst(rhsRaw);
    const syms = new Set<string>();
    if (lhsAst !== null) collectAstSymbols(lhsAst, syms);
    if (rhsAst !== null) collectAstSymbols(rhsAst, syms);
    eqCounter += 1;
    equations.push({
      id: `eq-${eqCounter}`,
      label,
      raw: cleaned,
      lhsRaw: lhsRaw.trim(),
      rhsRaw: rhsRaw.trim(),
      ast: lhsAst !== null && rhsAst !== null ? { lhs: lhsAst, rhs: rhsAst } : null,
      symbolsUsed: [...syms],
      line,
      section: sec.heading,
      sectionKind: sec.kind
    });
  };

  for (const sec of sections) {
    if (sec.kind === 'references') continue;
    let inEnv: 'equation' | 'align' | 'display' | null = null;
    let inTikzOrTabular = false;
    let envStartLine = sec.startLine;
    let envBuf: string[] = [];

    for (const { line, text } of sec.lines) {
      const trimmed = text.trim();
      if (inTikzOrTabular) {
        if (/\\end\{(?:tikzpicture|tabular)\}/.test(trimmed)) inTikzOrTabular = false;
        continue;
      }
      if (/\\begin\{(?:tikzpicture|tabular)\}/.test(trimmed)) {
        if (!/\\end\{(?:tikzpicture|tabular)\}/.test(trimmed)) inTikzOrTabular = true;
        continue;
      }
      if (inEnv === null) {
        if (/\\begin\{(?:equation\*?|align\*?|eqnarray\*?)\}/.test(trimmed)) {
          inEnv = /align|eqnarray/.test(trimmed) ? 'align' : 'equation';
          envStartLine = line;
          envBuf = [];
          const after = trimmed.replace(/.*\\begin\{(?:equation\*?|align\*?|eqnarray\*?)\}/, '').trim();
          if (after.length > 0 && !/\\end\{/.test(after)) envBuf.push(after);
          continue;
        }
        if (trimmed.startsWith('$$') || trimmed.startsWith('\\[')) {
          const singleLineClose =
            (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) ||
            (trimmed.startsWith('\\[') && trimmed.endsWith('\\]'));
          if (singleLineClose) {
            const inner = trimmed.replace(/^(?:\$\$|\\\[)|(?:\$\$|\\\])$/g, '').trim();
            pushEquation(inner, line, sec);
            continue;
          }
          inEnv = 'display';
          envStartLine = line;
          envBuf = [trimmed.replace(/^(?:\$\$|\\\[)/, '').trim()];
          continue;
        }

        // Inline equations `$lhs = rhs$` containing math operators
        for (const m of text.matchAll(/\$([^$]{3,160})\$/g)) {
          if (m[1].includes('=')) {
            pushEquation(m[1], line, sec);
          }
        }
      } else {
        const isEnd =
          /\\end\{(?:equation\*?|align\*?|eqnarray\*?)\}/.test(trimmed) ||
          (inEnv === 'display' && (trimmed.endsWith('$$') || trimmed.endsWith('\\]')));
        if (isEnd) {
          const before = trimmed
            .replace(/\\end\{(?:equation\*?|align\*?|eqnarray\*?)\}.*/, '')
            .replace(/(?:\$\$|\\\])$/, '')
            .trim();
          if (before.length > 0) envBuf.push(before);
          const body = envBuf.join(' ');
          const labelMatch = /\\label\{([^}]+)\}/.exec(body);
          if (inEnv === 'align' || /\\begin\{aligned\}/.test(body)) {
            for (const row of body.split(/\\\\/)) {
              if (row.includes('=')) pushEquation(row, envStartLine, sec, labelMatch?.[1]);
            }
          } else {
            pushEquation(body, envStartLine, sec, labelMatch?.[1]);
          }
          inEnv = null;
          envBuf = [];
        } else {
          envBuf.push(trimmed);
        }
      }
    }
  }

  // 3B. Fixed-point definitional propagation: if `LHS` is an unset symbol and every symbol on `RHS` is resolved & dimensionally valid, infer `LHS` dimension from `RHS`
  const lookupDimInMap = (symName: string): Dimension | null => {
    const direct = symbols.get(symName);
    if (direct?.dimension !== null && direct?.dimension !== undefined) return direct.dimension;
    const baseSub = /^([A-Za-z]+)_([A-Za-z0-9+-]+)$/.exec(symName);
    if (baseSub !== null) {
      const baseDef = symbols.get(baseSub[1]);
      if (baseDef !== undefined && baseDef.source === 'manuscript' && baseDef.dimension !== null) {
        return baseDef.dimension;
      }
    }
    return null;
  };
  const dimsEqual = (a: Dimension, b: Dimension): boolean =>
    a.length.numerator * b.length.denominator === b.length.numerator * a.length.denominator &&
    a.mass.numerator * b.mass.denominator === b.mass.numerator * a.mass.denominator &&
    a.time.numerator * b.time.denominator === b.time.numerator * a.time.denominator &&
    a.current.numerator * b.current.denominator === b.current.numerator * a.current.denominator &&
    a.temperature.numerator * b.temperature.denominator === b.temperature.numerator * a.temperature.denominator &&
    a.amount.numerator * b.amount.denominator === b.amount.numerator * a.amount.denominator;
  const inferAstDim = (node: EqAstNode): Dimension | null => {
    switch (node.kind) {
      case 'number':
        return DIMENSIONLESS;
      case 'symbol':
        return lookupDimInMap(node.name);
      case 'add':
      case 'sub': {
        const l = inferAstDim(node.left);
        const r = inferAstDim(node.right);
        return l !== null && r !== null && dimsEqual(l, r) ? l : null;
      }
      case 'mul': {
        const l = inferAstDim(node.left);
        const r = inferAstDim(node.right);
        return l !== null && r !== null ? dimMul(l, r) : null;
      }
      case 'div': {
        const l = inferAstDim(node.left);
        const r = inferAstDim(node.right);
        return l !== null && r !== null ? dimDiv(l, r) : null;
      }
      case 'pow': {
        const b = inferAstDim(node.base);
        if (b === null) return null;
        if (node.nonNumericExp !== undefined) {
          const e = inferAstDim(node.nonNumericExp);
          if (e === null || !dimsEqual(e, DIMENSIONLESS)) return null;
          return DIMENSIONLESS;
        }
        return dimPow(b, node.exponent);
      }
      case 'func': {
        const a = inferAstDim(node.arg);
        return a !== null && dimsEqual(a, DIMENSIONLESS) ? DIMENSIONLESS : null;
      }
      case 'derivative': {
        const ex = inferAstDim(node.expr);
        if (ex === null) return null;
        if (node.wrt === 'spatial-nabla') return null;
        const wd = lookupDimInMap(node.wrt);
        return wd !== null ? dimDiv(ex, dimPow(wd, rational(node.order, 1))) : null;
      }
    }
  };
  for (let pass = 0; pass < 4; pass += 1) {
    let changed = false;
    for (const eq of equations) {
      if (eq.ast === null) continue;
      let lhsCanon: string | null = null;
      let isFnDef = false;
      if (eq.ast.lhs.kind === 'symbol') {
        lhsCanon = eq.ast.lhs.name;
      } else {
        const fnHead = /^([\\A-Za-z][A-Za-z0-9_\\{}^\s]*)(?:\([^)]*\))+$/.exec(
          eq.lhsRaw.replace(/\\(?:mathbf|boldsymbol|vec|hat|bar|tilde|mathrm|mathcal|operatorname)\{([^}]*)\}/g, '$1').trim()
        );
        if (fnHead !== null) {
          lhsCanon = normalizeSymbolToken(fnHead[1]);
          isFnDef = true;
        }
      }
      if (lhsCanon === null || lhsCanon.length === 0) continue;
      const existing = symbols.get(lhsCanon);
      const rhsDim = inferAstDim(eq.ast.rhs);
      if (rhsDim === null) continue;
      const canShadowScalarWithFn =
        isFnDef &&
        existing !== undefined &&
        existing.line < eq.line &&
        !dimsEqual(existing.dimension ?? DIMENSIONLESS, rhsDim) &&
        dimsEqual(rhsDim, DIMENSIONLESS) &&
        !equations.some((prev) => prev.line < eq.line && prev.symbolsUsed.includes(lhsCanon!));
      if (existing !== undefined && !canShadowScalarWithFn) continue;
      const isDimless = dimsEqual(rhsDim, DIMENSIONLESS);
      const entry: ParsedSymbolDef = {
        symbol: lhsCanon,
        canonicalSymbol: lhsCanon,
        quantityName: `defined by ${eq.id}`,
        unitRaw: isDimless ? '1' : null,
        unit: isDimless ? unitFor('dimensionless') : null,
        dimension: rhsDim,
        line: eq.line,
        source: 'manuscript'
      };
      symbols.set(lhsCanon, entry);
      symbolList.push(entry);
      changed = true;
    }
    if (!changed) break;
  }

  // 3C. Theoretical/dimensionless manuscript symbol closure:
  // If manuscript explicitly establishes a dimensionless / natural-units mathematical framework
  // (e.g. `G=c=1`, `c=\hbar=1`, `dimensionless` in title/abstract, or >=2 domain membership declarations),
  // register remaining symbols in pure-dimensionless equations (equations with zero SI-unit symbols,
  // and only for symbols that do not also participate in any SI-unit equation)
  // as dimensionless mathematical variables so theoretical math/physics papers audit cleanly.
  const hasDimlessTitleOrAbstract = /\b(?:dimensionless|zero-float|unit-\s*and\s+redshift-invariant)\b/i.test(
    `${title} ${abstractText}`
  );
  const domainSymbolCount = symbolList.filter((s) => s.quantityName.includes('dimensionless domain')).length;
  if (isNaturalOrGeometricUnits || hasDimlessTitleOrAbstract || domainSymbolCount >= 2) {
    const symsInSIEquations = new Set<string>();
    for (const eq of equations) {
      const hasSIDim = eq.symbolsUsed.some((s) => {
        const d = lookupDimInMap(s);
        return d !== null && !dimsEqual(d, DIMENSIONLESS);
      });
      if (hasSIDim) {
        for (const s of eq.symbolsUsed) symsInSIEquations.add(s);
      }
    }
    for (const eq of equations) {
      const hasSIDimensionedSym = eq.symbolsUsed.some((s) => {
        const d = lookupDimInMap(s);
        return d !== null && !dimsEqual(d, DIMENSIONLESS);
      });
      if (hasSIDimensionedSym) continue;
      for (const s of eq.symbolsUsed) {
        if (!symbols.has(s) && lookupDimInMap(s) === null && !symsInSIEquations.has(s)) {
          registerDimensionlessIfUnset(s, `mathematical variable in ${eq.id}`, eq.line);
        }
      }
    }
  }

  // 4. Markdown Pipe Tables & LaTeX `tabular` Data Tables
  const tables: ParsedTable[] = [];
  let tableCounter = 0;

  const parseHeaderCell = (rawCell: string): ParsedTableHeader => {
    const clean = rawCell.replace(/\\textbf\{([^}]*)\}/g, '$1').replace(/[$]/g, '').trim();
    const paren = /^(.+?)\s*[([]\s*([^\])]+)\s*[)\]]$/.exec(clean);
    const name = (paren !== null ? paren[1] : clean).trim().toLowerCase();
    const unitRaw = paren !== null ? paren[2].trim() : null;
    const resolved = unitRaw !== null ? resolveUnitExpression(unitRaw, scales) : { unit: null, dimension: null };
    return {
      raw: rawCell.trim(),
      name,
      unitRaw,
      unit: resolved.unit,
      dimension: resolved.dimension
    };
  };

  const parseDataCell = (rawCell: string): ParsedTableCell => {
    const clean = rawCell.replace(/[$]/g, '').trim();
    const pm = /^(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*(?:±|\\pm|\+\/-)\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)$/i.exec(clean);
    if (pm !== null) {
      return { raw: clean, value: Number(pm[1]), uncertainty: Number(pm[2]) };
    }
    const parenUnc = /^(-?\d+(?:\.\d+)?)\((\d+)\)$/.exec(clean);
    if (parenUnc !== null) {
      const decimals = (parenUnc[1].split('.')[1] ?? '').length;
      return { raw: clean, value: Number(parenUnc[1]), uncertainty: Number(parenUnc[2]) * 10 ** -decimals };
    }
    const numOnly = /^(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)$/.exec(clean);
    if (numOnly !== null) {
      return { raw: clean, value: Number(numOnly[1]), uncertainty: null };
    }
    return { raw: clean, value: null, uncertainty: null };
  };

  for (const sec of sections) {
    if (sec.kind === 'references') continue;
    // 4a. Markdown pipe tables
    let i = 0;
    while (i < sec.lines.length) {
      const cur = sec.lines[i];
      if (cur.text.trim().startsWith('|') && i + 1 < sec.lines.length && /^\|\s*[-:]+/.test(sec.lines[i + 1].text.trim())) {
        const headerLine = cur;
        const headers = headerLine.text
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map(parseHeaderCell);
        const rows: ParsedTableRow[] = [];
        let hasUncertainty = false;
        let rIdx = i + 2;
        while (rIdx < sec.lines.length && sec.lines[rIdx].text.trim().startsWith('|')) {
          const rLine = sec.lines[rIdx];
          const cells = rLine.text
            .trim()
            .replace(/^\||\|$/g, '')
            .split('|')
            .map(parseDataCell);
          if (cells.some((c) => c.uncertainty !== null)) hasUncertainty = true;
          rows.push({
            line: rLine.line,
            label: cells[0]?.raw ?? `row-${rows.length + 1}`,
            cells
          });
          rIdx += 1;
        }
        tableCounter += 1;
        tables.push({
          id: `table-${tableCounter}`,
          caption: `${sec.heading} Table ${tableCounter}`,
          line: headerLine.line,
          section: sec.heading,
          sectionKind: sec.kind,
          headers,
          rows,
          hasUncertainty
        });
        i = rIdx;
        continue;
      }
      i += 1;
    }

    // 4b. LaTeX \begin{tabular}...\end{tabular}
    let inTabular = false;
    let tabStartLine = sec.startLine;
    let tabCaption = '';
    let tabBuf: ParsedLine[] = [];
    for (const l of sec.lines) {
      const capMatch = /\\caption\{([^}]+)\}/.exec(l.text);
      if (capMatch !== null) tabCaption = capMatch[1].trim();
      if (/\\begin\{tabular\}\{[^}]*\}/.test(l.text)) {
        inTabular = true;
        tabStartLine = l.line;
        tabBuf = [];
        continue;
      }
      if (inTabular) {
        if (/\\end\{tabular\}/.test(l.text)) {
          inTabular = false;
          const logicalRows: Array<{ line: number; cols: string[] }> = [];
          for (const tl of tabBuf) {
            const stripped = tl.text
              .replace(/\\(?:hline|toprule|midrule|bottomrule|cline\{[^}]*\})/g, '')
              .replace(/\\\\.*$/, '')
              .trim();
            if (stripped.length === 0 || !stripped.includes('&')) continue;
            logicalRows.push({ line: tl.line, cols: stripped.split('&').map((c) => c.trim()) });
          }
          if (logicalRows.length >= 2) {
            const headers = logicalRows[0].cols.map(parseHeaderCell);
            let hasUncertainty = false;
            const rows: ParsedTableRow[] = logicalRows.slice(1).map((lr, idx) => {
              const cells = lr.cols.map(parseDataCell);
              if (cells.some((c) => c.uncertainty !== null)) hasUncertainty = true;
              return {
                line: lr.line,
                label: cells[0]?.raw ?? `row-${idx + 1}`,
                cells
              };
            });
            tableCounter += 1;
            tables.push({
              id: `table-${tableCounter}`,
              caption: tabCaption || `${sec.heading} Table ${tableCounter}`,
              line: tabStartLine,
              section: sec.heading,
              sectionKind: sec.kind,
              headers,
              rows,
              hasUncertainty
            });
            tabCaption = '';
          }
          continue;
        }
        tabBuf.push(l);
      }
    }
  }

  // 5. Prose Quantitative Claims Extraction
  const claims: ParsedQuantitativeClaim[] = [];
  for (const sec of sections) {
    if (sec.kind === 'references') continue;
    for (const { line, text } of sec.lines) {
      if (text.trim().startsWith('|') || text.includes('&')) continue;
      // Relative % improvement/reduction claims:
      // "silicon carbide exhibits a 50.0% improvement in specific stiffness over structural steel"
      // "achieves a 35% increase in thermal conductivity compared to alumina"
      const relClaimRegex =
        /(?:([A-Za-z][A-Za-z0-9\s-]{2,36}?)\s+(?:exhibits?|achieves?|shows?|delivers?|yields?|demonstrates?)|confirm(?:s|ing)?)\s+an?\s+(-?\d+(?:\.\d+)?)\s*%\s*(improvement|increase|gain|enhancement|reduction|decrease)\s+in\s+([a-z][a-z\s-]{2,34}?)(?:\s+(?:of\s+([A-Za-z][A-Za-z0-9\s-]{2,34}?)\s+)?(?:over|compared\s+to|relative\s+to|versus|vs\.?)\s+([A-Za-z][A-Za-z0-9\s-]{2,34}?))?(?=[,.;)]|$)/gi;
      for (const m of text.matchAll(relClaimRegex)) {
        const entity = (m[5] ?? m[1] ?? '').replace(/^(?:that|where|across[^,]*,\s*)/i, '').trim() || null;
        const pct = Number(m[2]);
        const dirWord = m[3].toLowerCase();
        const metric = m[4].trim().toLowerCase();
        const baseline = m[6]?.trim().toLowerCase() ?? null;
        claims.push({
          entity: entity?.toLowerCase() ?? null,
          metric,
          value: pct,
          uncertainty: null,
          unitRaw: '%',
          unit: unitFor('percent'),
          dimension: DIMENSIONLESS,
          isRelativePct: true,
          comparisonKind: dirWord === 'reduction' || dirWord === 'decrease' ? 'reduction' : 'improvement',
          baselineEntity: baseline,
          section: sec.heading,
          sectionKind: sec.kind,
          line,
          sentence: text.trim()
        });
      }

      // Direct metric-value-unit claims:
      // "achieving a thermal efficiency of 92%"
      // "unreinforced polyethylene exhibited an elastic modulus of 420 GPa"
      // "isotropic Poisson ratio of 0.72"
      // "flow velocity reaches 4.2e8 m/s"
      const directMetricRegex =
        /(?:([A-Za-z][A-Za-z0-9\s-]{1,34}?)\s+(?:exhibits?|exhibited|has|had|achieves?|achieved|reaches?|reached|shows?|showed|measured\s+at)\s+(?:an?\s+)?)?\b(thermal efficiency|carnot efficiency|efficiency|elastic modulus|young'?s modulus|yield strength|tensile strength|density|thermal conductivity|specific heat capacity|fracture toughness|dynamic viscosity|poisson(?:'s)? ratio|drift velocity|flow speed|flow velocity|particle velocity|velocity|speed|temperature|specific stiffness)\s+(?:of|is|was|equals?|=|reaches?|reached|attains?|attained|exceeds?)\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*(?:±\s*(\d+(?:\.\d+)?)\s*)?(%|GPa|MPa|kPa|Pa|kg\/m\^3|kg\/m3|W\/\(m\*K\)|W\/\(m\\cdot K\)|W\/mK|W\s*m\^-1\s*K\^-1|m\/s|km\/s|K|kelvin|Pa\*s|mPa\*s|MN\*m\/kg)?/gi;
      for (const m of text.matchAll(directMetricRegex)) {
        const rawEntity = m[1]?.replace(/^(?:while|and|where|that|the|a|an|unreinforced|pure|bulk)\s+/gi, '').trim() ?? null;
        const metricNorm = m[2]
          .toLowerCase()
          .replace(/young'?s modulus/, 'elastic modulus')
          .replace(/poisson's ratio/, 'poisson ratio');
        const val = Number(m[3]);
        const unc = m[4] !== undefined ? Number(m[4]) : null;
        const unitStr = (m[5] ?? (metricNorm.includes('poisson') ? 'dimensionless' : '')).trim();
        const resolved = unitStr.length > 0 ? resolveUnitExpression(unitStr, scales) : { unit: null, dimension: null };
        claims.push({
          entity: rawEntity !== null && rawEntity.length > 1 ? rawEntity.toLowerCase() : null,
          metric: metricNorm,
          value: val,
          uncertainty: unc,
          unitRaw: unitStr,
          unit: resolved.unit,
          dimension: resolved.dimension,
          isRelativePct: unitStr === '%' && !metricNorm.includes('efficiency'),
          comparisonKind: 'absolute',
          section: sec.heading,
          sectionKind: sec.kind,
          line,
          sentence: text.trim()
        });
      }
    }
  }

  // 6. In-Text Citations & Bibliography Graph Extraction
  const inText: ParsedInTextCitation[] = [];
  const references: ParsedBibliographyEntry[] = [];

  for (const sec of sections) {
    if (sec.kind === 'references') {
      for (const { line, text } of sec.lines) {
        const trimmed = text.trim();
        if (trimmed.length === 0) continue;
        const bibitem = /^\\bibitem(?:\[[^\]]*\])?\{([^}]+)\}\s*(.*)$/.exec(trimmed);
        const bracketRef = /^\[([A-Za-z0-9_-]+)\]\s+(.+)$/.exec(trimmed);
        const numberedRef = /^(\d+)\.\s+(.+)$/.exec(trimmed);
        const match = bibitem ?? bracketRef ?? numberedRef;
        if (match !== null) {
          const key = match[1].trim();
          const body = match[2].trim();
          const yearMatch = /\b(18\d{2}|19\d{2}|20\d{2})\b/.exec(body);
          const doiMatch = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/.exec(body);
          const arxivMatch = /\barXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+\/\d{7})\b/i.exec(body);
          references.push({
            key,
            raw: body,
            year: yearMatch !== null ? Number(yearMatch[1]) : undefined,
            doi: doiMatch !== null ? doiMatch[1].replace(/[.,;)]+$/, '') : undefined,
            arxivId: arxivMatch !== null ? arxivMatch[1] : undefined,
            line
          });
        }
      }
      continue;
    }

    for (const { line, text } of sec.lines) {
      // LaTeX \cite{a, b}, \citep{...}, \citet{...}
      for (const m of text.matchAll(/\\cite[A-Za-z*]*\{([^}]+)\}/g)) {
        for (const rawKey of m[1].split(',')) {
          const key = rawKey.trim();
          if (key.length > 0) {
            inText.push({ key, line, section: sec.heading, sectionKind: sec.kind, sentence: text.trim() });
          }
        }
      }
      // Markdown / IEEE bracket citations [1], [1, 3], [2-4] (skip table lines & array indices)
      if (!text.trim().startsWith('|')) {
        for (const m of text.matchAll(/(?<![A-Za-z0-9_\\])\[(\d+(?:\s*[-,–]\s*\d+)*)\]/g)) {
          for (const part of m[1].split(',')) {
            const range = /^(\d+)\s*[-–]\s*(\d+)$/.exec(part.trim());
            if (range !== null) {
              const a = Number(range[1]);
              const b = Number(range[2]);
              if (b >= a && b - a <= 20) {
                for (let k = a; k <= b; k += 1) {
                  inText.push({ key: String(k), line, section: sec.heading, sectionKind: sec.kind, sentence: text.trim() });
                }
              }
            } else {
              inText.push({ key: part.trim(), line, section: sec.heading, sectionKind: sec.kind, sentence: text.trim() });
            }
          }
        }
      }
    }
  }

  // 5B. Premise/Causal Dependency Edges & Conjecture/Theorem Candidates
  const premiseEdges: ParsedPremiseEdge[] = [];
  const conjectureCandidates: ParsedConjectureCandidate[] = [];
  const normalizeNodeLabel = (raw: string): string =>
    raw
      .replace(/\$[^$]*\$/g, ' ')
      .replace(/\\(?:emph|textbf|texttt|mathrm)\{([^}]*)\}/g, '$1')
      .replace(/^(?:the|a|an|such|this|that)\s+/i, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

  for (const sec of sections) {
    if (sec.kind === 'references') continue;
    const fullSecText = sec.text;

    // Extract LaTeX \begin{conjecture|hypothesis|proposition|theorem} blocks
    const envRegex = /\\begin\{(conjecture|hypothesis|proposition|theorem)\}(?:\[([^\]]*)\])?([\s\S]*?)\\end\{\1\}/gi;
    for (const m of fullSecText.matchAll(envRegex)) {
      const kind = m[1].toLowerCase() as 'conjecture' | 'hypothesis' | 'proposition' | 'theorem';
      const titleOpt = (m[2] ?? '').trim();
      const bodyRaw = m[3]
        .replace(/\\label\{[^}]*\}/g, '')
        .replace(/\\(?:emph|textbf|texttt)\{([^}]*)\}/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
      const offsetLines = fullSecText.slice(0, m.index ?? 0).split('\n').length - 1;
      const lineNo = sec.startLine + offsetLines;
      const falsifierMatch = /(?:falsif(?:ied|iable)|refuted|rejected|disproved)\s+(?:if|when|whenever|by)\s+([^.?!;]{10,180})/i.exec(bodyRaw);
      const regimeMatch = /\b(?:for|when|under|across|regime)\s+([^.,;]{4,80})/i.exec(bodyRaw);
      conjectureCandidates.push({
        id: `conj-${conjectureCandidates.length + 1}`,
        claim: titleOpt.length > 0 ? `${titleOpt}: ${bodyRaw.slice(0, 220)}` : bodyRaw.slice(0, 220),
        kind,
        section: sec.heading,
        line: lineNo,
        falsifierHint: falsifierMatch !== null ? falsifierMatch[1].trim() : null,
        regimeHint: regimeMatch !== null ? regimeMatch[1].trim() : null
      });
    }

    for (const { line, text } of sec.lines) {
      const trimmed = text.trim();
      if (trimmed.length === 0 || trimmed.startsWith('\\') || trimmed.startsWith('|')) continue;

      for (const sent of trimmed.split(/(?<=[.!?])\s+/)) {
        // Directional premise/causal edges: `A causes B`, `A implies B`, `A requires B`, `A assumes B`
        const causalM =
          /^([A-Za-z][A-Za-z0-9\s_-]{1,42}?)\s+(causes?|induces?|implies?|requires?|assumes?|depends\s+on)\s+([A-Za-z][A-Za-z0-9\s_-]{1,42}?)(?=[.,;!?]|$)/i.exec(
            sent.replace(/^(?:Furthermore|Moreover|However|Therefore|Consequently|Thus|By\s+construction),\s+/i, '').trim()
          );
        if (causalM !== null) {
          const from = normalizeNodeLabel(causalM[1]);
          const verb = causalM[2].toLowerCase();
          const to = normalizeNodeLabel(causalM[3]);
          const pred: ParsedPremiseEdge['predicate'] =
            verb.startsWith('caus') || verb.startsWith('induc')
              ? 'causes'
              : verb.startsWith('impl')
                ? 'implies'
                : verb.startsWith('requir') || verb.startsWith('depend')
                  ? 'requires'
                  : 'assumes';
          if (from.length >= 2 && to.length >= 2 && from !== to) {
            premiseEdges.push({ from, predicate: pred, to, line, section: sec.heading, sentence: sent.trim() });
          }
        }

        // Prose conjecture / novel prediction statements
        const proseConj =
          /\b(?:we\s+(?:conjecture|propose|hypothesize|predict)\s+that|novel\s+(?:mechanism|law|invariant|conjecture)\s*[:—-]?)\s+([^.?!]{12,240})/i.exec(
            sent
          );
        if (proseConj !== null) {
          const falsifierMatch = /(?:falsif(?:ied|iable)|refuted|rejected)\s+(?:if|when|by)\s+([^.?!;]{8,160})/i.exec(sent);
          conjectureCandidates.push({
            id: `conj-${conjectureCandidates.length + 1}`,
            claim: proseConj[1].trim(),
            kind: 'novel-law',
            section: sec.heading,
            line,
            falsifierHint: falsifierMatch !== null ? falsifierMatch[1].trim() : null,
            regimeHint: null
          });
        }
      }
    }
  }

  return {
    title,
    titleLine,
    abstractText,
    abstractLine,
    sections,
    symbols,
    symbolList,
    parameters,
    parameterList,
    equations,
    tables,
    claims,
    premiseEdges,
    conjectureCandidates,
    citations: { inText, references },
    rawLines
  };
}
