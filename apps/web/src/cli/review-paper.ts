#!/usr/bin/env node
/**
 * review-paper — 7-Layer Sandboxed Scientific Paper Referee CLI (Phase B4).
 *
 * Usage:
 *   npm run review-paper -- path/to/manuscript.tex [--online-citations] [--md report.md] [--json report.json]
 *   npm run review-paper -- --demo
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { argValue as arg } from './lib/args';
import { DEMO_SEEDED_ERROR_MANUSCRIPT } from '../learning/paperReviewTypes';
import { OBSERVER_OPTIONS } from '../observer/options';
import { ObserverSession } from '../observer/engine';
import { TeacherAgent } from '../teacher/TeacherAgent';
import { CONVERSATION_CUE_TOKENS } from '../teacher/conversation';
import { DECK_1000 } from '../teacher/decks';
import { PRIME_SPACE, deckVocabulary } from '../teacher/primeSignature';
import { reviewPaperWithTeacher } from '../teacher/science/paperReviewer';
import { buildScienceCorpora } from './fetch-science';

async function main(): Promise<void> {
  const positional = process.argv.slice(2).filter((a) => !a.startsWith('-'));
  const useDemo = process.argv.includes('--demo') || positional.length === 0;
  const onlineCitations = process.argv.includes('--online-citations');
  const authorBlind = !process.argv.includes('--no-blind');
  const mdOut = arg('--md', '');
  const jsonOut = arg('--json', '');

  let manuscriptText = DEMO_SEEDED_ERROR_MANUSCRIPT;
  if (!useDemo) {
    const filePath = resolve(positional[0]);
    if (!existsSync(filePath)) {
      console.error(`[review-paper] file not found: ${filePath}`);
      process.exit(1);
    }
    manuscriptText = readFileSync(filePath, 'utf8');
  }

  const baseDeck = DECK_1000.slice(0, 120);
  const vocab = deckVocabulary([...baseDeck, ...CONVERSATION_CUE_TOKENS.map((w) => ({ word: w }))], PRIME_SPACE);
  const session = new ObserverSession(
    {
      primeCount: 64,
      gridSize: 128,
      memoryMode: 'compact',
      smfWidth: 16,
      memoryCapacity: OBSERVER_OPTIONS.memoryCapacity,
      vocabulary: vocab
    },
    100
  );
  await session.initialize();
  const teacher = new TeacherAgent(session, baseDeck, null, 500, 4, 7);
  teacher.teachScienceMetrologyFoundation();

  // Seed STEM ontology edges (fast graph-only load, zero persistence side effects)
  const corpora = buildScienceCorpora({ full: true });
  const terms = new Set<string>();
  for (const r of corpora.relations) {
    terms.add(r.subject);
    if (r.predicate !== 'measured-in') terms.add(r.object);
  }
  teacher.growVocabulary([...terms], { allowMultiWord: true });
  teacher.ingestRelationBatch({
    relations: corpora.relations
      .filter((r) => r.negated !== true)
      .map((r) => ({
        subject: r.subject,
        predicate: r.predicate,
        object: r.object,
        source: r.source ?? 'science-ontology',
        origin: 'science' as const,
        strength: 1,
        sourceClasses: ['science-ontology']
      })),
    negations: corpora.relations
      .filter((r) => r.negated === true)
      .map((r) => ({
        subject: r.subject,
        predicate: r.predicate,
        object: r.object,
        evidence: r.source ?? 'science-ontology'
      })),
    skipped: 0,
    read: corpora.relations.length
  });

  const report = await reviewPaperWithTeacher(teacher, manuscriptText, {
    verifyCitationsOnline: onlineCitations,
    authorBlind
  });

  // eslint-disable-next-line no-console
  console.log(report.markdown);

  if (mdOut.length > 0) {
    writeFileSync(resolve(mdOut), report.markdown, 'utf8');
  }
  if (jsonOut.length > 0) {
    writeFileSync(resolve(jsonOut), JSON.stringify(report, null, 2) + '\n', 'utf8');
  }

  session.dispose();
}

void main();
