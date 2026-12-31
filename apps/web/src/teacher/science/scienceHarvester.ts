/**
 * CITATION-BACKED GROUNDED SCIENCE GAP HARVESTER (Phase S4-A).
 *
 * When the observer identifies unanswered epistemic curiosity gaps (`gapList()`)
 * or holds `open` conjectures, `harvestScienceGap` searches:
 *   1. Local citation-tagged scientific passages (`science-passages.jsonl`,
 *      e.g. `openstax-physics:*`, `openstax-materials:*`, `arxiv:*`), and
 *   2. Optionally the public arXiv Atom API (`export.arxiv.org/api/query`)
 *      when `allowNetwork === true`.
 *
 * Every harvested passage is fed strictly through `teacher.readFrom(text, citationId)`
 * — Tabula's reversible precision claim grammar — so zero unparsed hallucinations
 * enter the graph, single-source arXiv claims remain hedged until corroborated by
 * a second independent source class, and exact citation IDs are preserved on every edge!
 */
import { existsSync, readFileSync } from 'node:fs';
import { get as httpsGet } from 'node:https';
import { join } from 'node:path';
import type { TeacherAgent } from '../TeacherAgent';

export interface SciencePassageRecord {
  title: string;
  text: string;
}

export interface HarvestResult {
  topic: string;
  passagesMatched: number;
  citations: string[];
  edgesAccepted: number;
  negationsAccepted: number;
}

export function loadLocalSciencePassages(corpusDir: string): SciencePassageRecord[] {
  const file = join(corpusDir, 'science-passages.jsonl');
  if (!existsSync(file)) return [];
  const out: SciencePassageRecord[] = [];
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (line.length === 0) continue;
    try {
      const parsed = JSON.parse(line) as Partial<SciencePassageRecord>;
      if (typeof parsed.title === 'string' && typeof parsed.text === 'string') {
        out.push({ title: parsed.title, text: parsed.text });
      }
    } catch {
      // ignore malformed row
    }
  }
  return out;
}

export function queryArxivAbstracts(topic: string, maxResults = 3): Promise<SciencePassageRecord[]> {
  const q = encodeURIComponent(`all:"${topic.trim()}" AND (cat:cond-mat.mtrl-sci OR cat:physics.app-ph OR cat:physics.class-ph OR cat:physics.flu-dyn)`);
  const url = `https://export.arxiv.org/api/query?search_query=${q}&start=0&max_results=${maxResults}`;
  return new Promise((resolvePromise) => {
    const req = httpsGet(url, { headers: { 'User-Agent': 'Tabula-Science-Harvester/1.0' } }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        resolvePromise([]);
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        const xml = Buffer.concat(chunks).toString('utf8');
        const entries = xml.split('<entry>').slice(1);
        const out: SciencePassageRecord[] = [];
        for (const entry of entries) {
          const idMatch = /<id>([^<]+)<\/id>/.exec(entry);
          const summaryMatch = /<summary>([\s\S]*?)<\/summary>/.exec(entry);
          if (idMatch !== null && summaryMatch !== null) {
            const arxivId = idMatch[1].trim().split('/').pop() ?? 'unknown';
            const text = summaryMatch[1].replace(/\s+/g, ' ').trim();
            if (text.length > 30) out.push({ title: `arxiv:${arxivId}`, text });
          }
        }
        resolvePromise(out);
      });
    });
    req.on('error', () => resolvePromise([]));
    req.setTimeout(8000, () => {
      req.destroy();
      resolvePromise([]);
    });
  });
}

export async function harvestScienceTopic(
  teacher: TeacherAgent,
  topic: string,
  options: {
    localPassages?: readonly SciencePassageRecord[];
    corpusDir?: string;
    allowNetwork?: boolean;
    maxPassages?: number;
  } = {}
): Promise<HarvestResult> {
  const cleanTopic = topic.trim().toLowerCase();
  if (cleanTopic.length < 2) {
    return { topic: cleanTopic, passagesMatched: 0, citations: [], edgesAccepted: 0, negationsAccepted: 0 };
  }
  const pool =
    options.localPassages ??
    (options.corpusDir !== undefined ? loadLocalSciencePassages(options.corpusDir) : []);

  const keywords = cleanTopic.split(/\s+/).filter((w) => w.length >= 3);
  const scored = pool
    .map((p) => {
      const hay = `${p.title} ${p.text}`.toLowerCase();
      let score = hay.includes(cleanTopic) ? 4 : 0;
      for (const kw of keywords) {
        if (hay.includes(kw)) score += 1;
      }
      return { passage: p, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, options.maxPassages ?? 4)
    .map((item) => item.passage);

  if (scored.length === 0 && options.allowNetwork === true) {
    const remote = await queryArxivAbstracts(cleanTopic, options.maxPassages ?? 3);
    scored.push(...remote);
  }

  let edgesAccepted = 0;
  let negationsAccepted = 0;
  const citations: string[] = [];
  for (const doc of scored) {
    const read = teacher.readFrom(doc.text, doc.title);
    edgesAccepted += read.accepted;
    negationsAccepted += read.negations;
    citations.push(doc.title);
  }

  return {
    topic: cleanTopic,
    passagesMatched: scored.length,
    citations,
    edgesAccepted,
    negationsAccepted
  };
}
