import { getApiPricingTier } from '@/data/clients';
import { getRivalDefById } from '@/data/rivals';
import { SIM_CONSTANTS } from './contracts';
import type { RivalsEngine } from './contracts';
import { pushNotification, roundTo } from './notifications';
import { randomInt, randomRange } from './rng';
import type { GameState, MarketHistoryPoint, RivalId, RivalState } from './types';

function computeScore(quality: number, priceIndex: number, reputation: number): number {
  return quality * 0.65 + (100 - priceIndex) * 0.15 + reputation * 0.2;
}

export function softmaxShares(scores: number[], temperature: number): number[] {
  if (scores.length === 0) return [];
  const maxScore = Math.max(...scores);
  const exps = scores.map((s) => Math.exp((s - maxScore) / temperature));
  const sumExp = exps.reduce((a, b) => a + b, 0);
  if (sumExp <= 0) {
    return scores.map(() => roundTo(100 / scores.length, 2));
  }

  const shares = exps.map((e) => roundTo((e / sumExp) * 100, 2));
  const sum = shares.reduce((a, b) => a + b, 0);
  const drift = roundTo(100 - sum, 2);

  if (drift !== 0) {
    let maxIdx = 0;
    for (let i = 1; i < shares.length; i++) {
      if (shares[i] > shares[maxIdx]) maxIdx = i;
    }
    shares[maxIdx] = roundTo(shares[maxIdx] + drift, 2);
  }

  return shares;
}

export function recalculateMarketShares(state: GameState): GameState {
  const publishedModels = state.models.filter((m) => m.status === 'published');
  const bestPlayerModel =
    publishedModels.length > 0
      ? publishedModels.reduce((best, current) => {
          const bestQ = best.finalQuality?.overall ?? best.estimatedQuality.overall;
          const curQ = current.finalQuality?.overall ?? current.estimatedQuality.overall;
          return curQ > bestQ ? current : best;
        })
      : null;

  const rivalScores = state.rivals.map((r) =>
    computeScore(r.quality, r.priceIndex, r.reputation),
  );

  if (!bestPlayerModel) {
    const shares = softmaxShares(rivalScores, SIM_CONSTANTS.SOFTMAX_TEMPERATURE);
    return {
      ...state,
      previousPlayerMarketSharePct: state.playerMarketSharePct,
      playerMarketSharePct: 0,
      rivals: state.rivals.map((rival, idx) => ({
        ...rival,
        previousMarketSharePct: rival.marketSharePct,
        marketSharePct: shares[idx],
      })),
    };
  }

  const playerQuality =
    bestPlayerModel.finalQuality?.overall ?? bestPlayerModel.estimatedQuality.overall;
  const playerPriceIndex = getApiPricingTier(bestPlayerModel.priceTier).priceIndex;
  const playerScore = computeScore(playerQuality, playerPriceIndex, state.reputation);

  const shares = softmaxShares(
    [...rivalScores, playerScore],
    SIM_CONSTANTS.SOFTMAX_TEMPERATURE,
  );
  const playerShare = shares[shares.length - 1];

  return {
    ...state,
    previousPlayerMarketSharePct: state.playerMarketSharePct,
    playerMarketSharePct: playerShare,
    rivals: state.rivals.map((rival, idx) => ({
      ...rival,
      previousMarketSharePct: rival.marketSharePct,
      marketSharePct: shares[idx],
    })),
  };
}

function formatNextModelName(prefix: string, releaseNumber: number): string {
  const major = releaseNumber + 3;
  return `${prefix}-${major}`;
}

export function stepRivalsDaily(state: GameState): GameState {
  let rng = state.rng;
  const launches: Array<{ rivalName: string; modelName: string; quality: number }> = [];

  const nextRivals: RivalState[] = state.rivals.map((rival) => {
    const countdown = rival.launchCountdownDays - 1;
    if (countdown > 0) {
      return {
        ...rival,
        launchCountdownDays: countdown,
      };
    }

    const def = getRivalDefById(rival.id);
    const qualityGain = randomRange(rng, 1.5, 3.0);
    rng = qualityGain.next;
    const nextInterval = randomInt(rng, def.launchIntervalMinDays, def.launchIntervalMaxDays);
    rng = nextInterval.next;

    const nextRelease = rival.releaseNumber + 1;
    const nextQuality = Math.min(
      rival.qualityCeiling,
      roundTo(rival.quality + qualityGain.value, 1),
    );
    const nextModelName = formatNextModelName(def.modelPrefix, nextRelease);
    const nextReputation = Math.min(98, roundTo(rival.reputation + 0.5, 1));

    launches.push({
      rivalName: rival.name,
      modelName: nextModelName,
      quality: Math.round(nextQuality),
    });

    return {
      ...rival,
      modelName: nextModelName,
      releaseNumber: nextRelease,
      quality: nextQuality,
      reputation: nextReputation,
      launchCountdownDays: nextInterval.value,
    };
  });

  let nextState: GameState = {
    ...state,
    rng,
    rivals: nextRivals,
  };

  nextState = recalculateMarketShares(nextState);

  const rivalShares = nextState.rivals.reduce(
    (acc, rival) => {
      acc[rival.id] = rival.marketSharePct;
      return acc;
    },
    {} as Record<RivalId, number>,
  );

  const snapshot: MarketHistoryPoint = {
    day: nextState.clock.day,
    playerSharePct: nextState.playerMarketSharePct,
    rivals: rivalShares,
  };

  const existingHistory = nextState.marketHistory;
  const updatedHistory =
    existingHistory.length > 0 &&
    existingHistory[existingHistory.length - 1].day === snapshot.day
      ? [...existingHistory.slice(0, -1), snapshot]
      : [...existingHistory, snapshot];

  nextState = {
    ...nextState,
    marketHistory: updatedHistory.slice(-SIM_CONSTANTS.MAX_MARKET_HISTORY_DAYS),
  };

  for (const launch of launches) {
    nextState = pushNotification(nextState, {
      severity: 'info',
      type: 'rival',
      code: 'notif.rivalLaunch',
      params: {
        rival: launch.rivalName,
        model: launch.modelName,
        quality: launch.quality,
      },
    });
  }

  return nextState;
}

export const rivalsEngine: RivalsEngine = {
  recalculateMarketShares,
  stepRivalsDaily,
};
