import type { DatasetDefinition } from '@/sim/types';

export const DATASETS: readonly DatasetDefinition[] = [
  {
    id: 'dataset_web_public',
    nameKey: 'dataset.webPublic.name',
    descriptionKey: 'dataset.webPublic.desc',
    priceEur: 0,
    sizeTb: 0.4,
    quality: 45,
    specialtyBonus: 'general',
    specialtyBonusPoints: 0,
    isFreeStarter: true,
  },
  {
    id: 'dataset_open_code',
    nameKey: 'dataset.openCode.name',
    descriptionKey: 'dataset.openCode.desc',
    priceEur: 2200,
    sizeTb: 0.8,
    quality: 68,
    specialtyBonus: 'coding',
    specialtyBonusPoints: 6,
  },
  {
    id: 'dataset_curated_dialogues',
    nameKey: 'dataset.curatedDialogues.name',
    descriptionKey: 'dataset.curatedDialogues.desc',
    priceEur: 4500,
    sizeTb: 1.2,
    quality: 76,
    specialtyBonus: 'conversational',
    specialtyBonusPoints: 6,
  },
  {
    id: 'dataset_stem_reasoning',
    nameKey: 'dataset.stemReasoning.name',
    descriptionKey: 'dataset.stemReasoning.desc',
    priceEur: 9500,
    sizeTb: 2.0,
    quality: 85,
    specialtyBonus: 'reasoning',
    specialtyBonusPoints: 7,
  },
  {
    id: 'dataset_enterprise_licensed',
    nameKey: 'dataset.enterpriseLicensed.name',
    descriptionKey: 'dataset.enterpriseLicensed.desc',
    priceEur: 18000,
    sizeTb: 3.5,
    quality: 90,
    specialtyBonus: 'general',
    specialtyBonusPoints: 5,
  },
] as const;

const DATASET_MAP = new Map<string, DatasetDefinition>(DATASETS.map((d) => [d.id, d]));

export function getDatasetById(id: string): DatasetDefinition | undefined {
  return DATASET_MAP.get(id);
}
