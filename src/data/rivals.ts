import type { RivalDefinition, RivalId } from '@/sim/types';

export const RIVAL_DEFINITIONS: readonly RivalDefinition[] = [
  {
    id: 'openajo',
    name: 'OpenAjo',
    color: '#A855F7',
    specialty: 'conversational',
    modelPrefix: 'OA',
    initialVersion: 'OA-4',
    initialQuality: 84,
    initialPriceIndex: 62,
    initialReputation: 88,
    initialMarketSharePct: 30,
    launchIntervalMinDays: 28,
    launchIntervalMaxDays: 42,
    qualityCeiling: 97,
  },
  {
    id: 'claudia',
    name: 'ClaudIA',
    color: '#F97316',
    specialty: 'coding',
    modelPrefix: 'ClaudIA',
    initialVersion: 'ClaudIA-3.5',
    initialQuality: 82,
    initialPriceIndex: 58,
    initialReputation: 82,
    initialMarketSharePct: 20,
    launchIntervalMinDays: 26,
    launchIntervalMaxDays: 40,
    qualityCeiling: 96,
  },
  {
    id: 'geminito',
    name: 'Geminito',
    color: '#3B82F6',
    specialty: 'reasoning',
    modelPrefix: 'Gemi',
    initialVersion: 'Gemi-2',
    initialQuality: 80,
    initialPriceIndex: 50,
    initialReputation: 79,
    initialMarketSharePct: 18,
    launchIntervalMinDays: 25,
    launchIntervalMaxDays: 39,
    qualityCeiling: 96,
  },
  {
    id: 'microsofa',
    name: 'MicroSofá',
    color: '#06B6D4',
    specialty: 'conversational',
    modelPrefix: 'SofáAI',
    initialVersion: 'SofáAI',
    initialQuality: 76,
    initialPriceIndex: 54,
    initialReputation: 76,
    initialMarketSharePct: 13,
    launchIntervalMinDays: 30,
    launchIntervalMaxDays: 45,
    qualityCeiling: 94,
  },
  {
    id: 'metamente',
    name: 'MetaMente',
    color: '#EAB308',
    specialty: 'coding',
    modelPrefix: 'MetaMente',
    initialVersion: 'MetaMente-L',
    initialQuality: 74,
    initialPriceIndex: 28,
    initialReputation: 70,
    initialMarketSharePct: 10,
    launchIntervalMinDays: 25,
    launchIntervalMaxDays: 38,
    qualityCeiling: 93,
  },
  {
    id: 'antropicon',
    name: 'Antropicón',
    color: '#EF4444',
    specialty: 'reasoning',
    modelPrefix: 'Antropicón',
    initialVersion: 'Antropicón-2',
    initialQuality: 77,
    initialPriceIndex: 60,
    initialReputation: 72,
    initialMarketSharePct: 9,
    launchIntervalMinDays: 30,
    launchIntervalMaxDays: 44,
    qualityCeiling: 95,
  },
] as const;

const RIVAL_MAP = new Map<RivalId, RivalDefinition>(RIVAL_DEFINITIONS.map((r) => [r.id, r]));

export function getRivalDefById(id: RivalId): RivalDefinition {
  const def = RIVAL_MAP.get(id);
  if (!def) {
    throw new Error(`Unknown rival id: ${id}`);
  }
  return def;
}
