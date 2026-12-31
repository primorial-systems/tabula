/**
 * DOMAIN DECKS — the specialized sub-networks.
 *
 * The council is a network of observers, each the expert of a domain. A
 * domain is defined by ANCHOR WORDS: a deck word belongs to a domain when
 * its WordNet definition (or the word itself) contains one of the domain's
 * anchors. Deterministic given the deck — the same word list every run —
 * which is what makes the council bench reproducible.
 */
import { ACTIVE_DECK } from './decks';
import type { DeckWord } from './deck';

export type DomainName = 'nature' | 'daily' | 'mind';

export const DOMAIN_ANCHORS: Record<DomainName, readonly string[]> = {
  nature: [
    'animal', 'bird', 'fish', 'plant', 'tree', 'flower', 'leaf', 'root', 'seed',
    'water', 'sea', 'river', 'lake', 'ocean', 'mountain', 'hill', 'forest',
    'sky', 'weather', 'sun', 'moon', 'star', 'storm', 'rain', 'snow', 'wind',
    'cloud', 'stone', 'soil', 'wing', 'feather', 'insect', 'mammal', 'reptile',
    'wild', 'grow', 'nest', 'claw', 'beak', 'fur'
  ],
  daily: [
    'house', 'home', 'kitchen', 'food', 'bread', 'milk', 'cheese', 'chair',
    'table', 'bed', 'room', 'door', 'window', 'car', 'road', 'street', 'city',
    'village', 'clothes', 'shirt', 'shoe', 'hat', 'coat', 'cook', 'meal',
    'drink', 'cup', 'plate', 'knife', 'fork', 'work', 'job', 'store', 'shop',
    'buy', 'sell', 'money', 'family', 'friend', 'child', 'baby'
  ],
  mind: [
    'thought', 'mind', 'idea', 'feeling', 'emotion', 'word', 'language',
    'speech', 'write', 'read', 'know', 'believe', 'understand', 'memory',
    'remember', 'learn', 'teach', 'dream', 'hope', 'wish', 'fear', 'love',
    'hate', 'question', 'answer', 'story', 'book', 'music', 'song', 'hear',
    'listen', 'speak', 'say', 'tell', 'name', 'meaning', 'imagine', 'reason'
  ]
};

const ANCHOR_RE: Record<DomainName, RegExp> = {
  nature: new RegExp(`\\b(${DOMAIN_ANCHORS.nature.join('|')})\\b`, 'i'),
  daily: new RegExp(`\\b(${DOMAIN_ANCHORS.daily.join('|')})\\b`, 'i'),
  mind: new RegExp(`\\b(${DOMAIN_ANCHORS.mind.join('|')})\\b`, 'i')
};

/** The deck, split into deterministic domain decks (frequency order, capped). */
export function domainDecks(cap = 2000): Record<DomainName, DeckWord[]> {
  const decks: Record<DomainName, DeckWord[]> = { nature: [], daily: [], mind: [] };
  const counts: Record<DomainName, number> = { nature: 0, daily: 0, mind: 0 };
  for (const entry of ACTIVE_DECK) {
    const definition = entry.definition.toLowerCase();
    for (const domain of Object.keys(ANCHOR_RE) as DomainName[]) {
      if (counts[domain] >= cap) continue;
      if (ANCHOR_RE[domain].test(definition) || ANCHOR_RE[domain].test(entry.word)) {
        decks[domain].push(entry);
        counts[domain] += 1;
      }
    }
  }
  return decks;
}

export type StemDomainName = 'mechanics' | 'thermodynamics' | 'electromagnetism' | 'materials';

export const STEM_DOMAIN_ANCHORS: Record<StemDomainName, readonly string[]> = {
  mechanics: [
    'force', 'mass', 'motion', 'velocity', 'acceleration', 'momentum', 'torque', 'stress', 'strain',
    'elastic', 'beam', 'deflection', 'stiffness', 'pressure', 'pascal', 'newton', 'viscosity',
    'reynolds', 'mach', 'laminar', 'turbulent', 'wave', 'acoustic', 'sound', 'gravity', 'oscillation'
  ],
  thermodynamics: [
    'heat', 'temperature', 'kelvin', 'thermal', 'entropy', 'energy', 'joule', 'watt', 'conduction',
    'convection', 'radiation', 'fourier', 'biot', 'prandtl', 'diffusivity', 'expansion', 'phase',
    'melting', 'boiling', 'gas', 'specific heat', 'equilibrium', 'cryogenic'
  ],
  electromagnetism: [
    'electric', 'charge', 'current', 'ampere', 'voltage', 'volt', 'resistance', 'ohm', 'resistivity',
    'conductivity', 'siemens', 'capacitance', 'farad', 'inductance', 'henry', 'magnetic', 'tesla',
    'weber', 'dielectric', 'permittivity', 'permeability', 'photon', 'electromagnetic', 'bandgap', 'semiconductor'
  ],
  materials: [
    'crystal', 'lattice', 'amorphous', 'grain', 'dislocation', 'alloy', 'steel', 'aluminum', 'titanium',
    'copper', 'tungsten', 'ceramic', 'carbide', 'nitride', 'alumina', 'silica', 'glass', 'polymer',
    'composite', 'yield', 'fracture', 'toughness', 'hardness', 'fatigue', 'creep', 'corrosion', 'piezoelectric'
  ]
};

const STEM_ANCHOR_RE: Record<StemDomainName, RegExp> = {
  mechanics: new RegExp(`\\b(${STEM_DOMAIN_ANCHORS.mechanics.join('|')})\\b`, 'i'),
  thermodynamics: new RegExp(`\\b(${STEM_DOMAIN_ANCHORS.thermodynamics.join('|')})\\b`, 'i'),
  electromagnetism: new RegExp(`\\b(${STEM_DOMAIN_ANCHORS.electromagnetism.join('|')})\\b`, 'i'),
  materials: new RegExp(`\\b(${STEM_DOMAIN_ANCHORS.materials.join('|')})\\b`, 'i')
};

/** Specialist Physics, Continuum/Thermal/EM & Materials Science council shard decks. */
export function stemDomainDecks(cap = 2500): Record<StemDomainName, DeckWord[]> {
  const decks: Record<StemDomainName, DeckWord[]> = {
    mechanics: [],
    thermodynamics: [],
    electromagnetism: [],
    materials: []
  };
  const counts: Record<StemDomainName, number> = {
    mechanics: 0,
    thermodynamics: 0,
    electromagnetism: 0,
    materials: 0
  };
  // Walk technical concepts (appended tail of ACTIVE_DECK) first so every specialist shard holds its full STEM vocabulary, then backfill base English anchors.
  const ordered = [...ACTIVE_DECK].reverse();
  for (const entry of ordered) {
    const definition = entry.definition.toLowerCase();
    for (const domain of Object.keys(STEM_ANCHOR_RE) as StemDomainName[]) {
      if (counts[domain] >= cap) continue;
      if (STEM_ANCHOR_RE[domain].test(definition) || STEM_ANCHOR_RE[domain].test(entry.word)) {
        decks[domain].push(entry);
        counts[domain] += 1;
      }
    }
  }
  return decks;
}