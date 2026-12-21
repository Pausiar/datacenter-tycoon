import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus, Trophy } from 'lucide-react';
import { getRivalDefById } from '@/data';
import { formatPercent, t } from '@/i18n';
import type { RivalState } from '@/sim/types';
import { useGameStore } from '../store/GameStoreContext';
import { tr } from '../utils/i18nHelper';
import { getBestPublishedModel, getPlayerPriceIndex } from '../utils/simHelpers';
import { DonutChart, MultiLineChart } from './Charts';
import { ModalShell } from './ModalShell';
import { StatBar } from './StatBar';

const PLAYER_COLOR = '#22C55E';

export function MarketPanel() {
  const game = useGameStore((s) => s.game);
  const closeModal = useGameStore((s) => s.closeModal);
  const [selectedRivalId, setSelectedRivalId] = useState<string>(game.rivals[0]?.id ?? '');

  const bestModel = getBestPublishedModel(game);
  const playerQuality = bestModel?.finalQuality?.overall ?? bestModel?.estimatedQuality.overall ?? 0;

  const leaderboard = useMemo(() => {
    const playerEntry = {
      id: 'player',
      name: game.companyName,
      isPlayer: true,
      color: PLAYER_COLOR,
      modelName: bestModel ? `${bestModel.name} (${bestModel.size})` : '-',
      quality: playerQuality,
      sharePct: game.playerMarketSharePct,
      prevSharePct: game.previousPlayerMarketSharePct,
      reputation: game.reputation,
      priceIndex: getPlayerPriceIndex(game),
      specialty: bestModel?.specialty ?? 'conversational',
      nextLaunchDays: null as number | null,
    };

    const rivalEntries = game.rivals.map((r: RivalState) => ({
      id: r.id,
      name: r.name,
      isPlayer: false,
      color: getRivalDefById(r.id).color,
      modelName: r.modelName,
      quality: r.quality,
      sharePct: r.marketSharePct,
      prevSharePct: r.previousMarketSharePct,
      reputation: r.reputation,
      priceIndex: r.priceIndex,
      specialty: r.specialty,
      nextLaunchDays: r.launchCountdownDays,
    }));

    return [playerEntry, ...rivalEntries].sort((a, b) => b.sharePct - a.sharePct);
  }, [game, bestModel, playerQuality]);

  const donutSlices = leaderboard.map((row) => ({
    id: row.id,
    label: row.isPlayer ? `${row.name} (${t('market.playerBadge', undefined, game.locale)})` : row.name,
    value: row.sharePct,
    color: row.color,
  }));

  const history = game.marketHistory;
  const lineLabels = history.map((pt) => `D${pt.day}`);
  const lineSeries = [
    {
      id: 'player',
      label: game.companyName,
      color: PLAYER_COLOR,
      values: history.map((pt) => pt.playerSharePct),
      strokeWidth: 2.5,
    },
    ...game.rivals.map((r) => ({
      id: r.id,
      label: r.name,
      color: getRivalDefById(r.id).color,
      values: history.map((pt) => pt.rivals[r.id] ?? 0),
      strokeWidth: 1.75,
    })),
  ];

  const selectedRival = game.rivals.find((r) => r.id === selectedRivalId) ?? game.rivals[0] ?? null;
  const selectedRivalColor = selectedRival ? getRivalDefById(selectedRival.id).color : PLAYER_COLOR;

  return (
    <ModalShell
      title={t('market.title', undefined, game.locale)}
      subtitle={`${t('market.share', undefined, game.locale)}: ${formatPercent(game.playerMarketSharePct, game.locale, 1)}`}
      icon={<Trophy className="h-4 w-4 text-dc-energy" />}
      size="full"
      onClose={closeModal}
    >
      <div className="space-y-3">
        {/* Charts row */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-3 lg:col-span-5">
            <h3 className="mb-2 text-xs font-semibold text-dc-text">
              {t('market.shareChart', undefined, game.locale)}
            </h3>
            <DonutChart
              slices={donutSlices}
              size={140}
              strokeWidth={20}
              centerTop={formatPercent(game.playerMarketSharePct, game.locale, 1)}
              centerBottom={t('market.playerBadge', undefined, game.locale)}
            />
          </div>

          <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-3 lg:col-span-7">
            <h3 className="mb-2 text-xs font-semibold text-dc-text">
              {t('market.historyChart', undefined, game.locale)}
            </h3>
            <MultiLineChart
              series={lineSeries}
              labels={lineLabels}
              height={145}
              minY={0}
              maxY={45}
              formatY={(v) => `${v.toFixed(0)}%`}
              emptyText={t('common.none', undefined, game.locale)}
            />
          </div>
        </div>

        {/* Leaderboard + Rival detail */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-xl border border-dc-border bg-dc-bg/70 lg:col-span-8">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-dc-border bg-dc-surface text-[10px] uppercase text-dc-muted">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">{t('market.company', undefined, game.locale)}</th>
                  <th className="px-3 py-2">{t('market.flagship', undefined, game.locale)}</th>
                  <th className="px-3 py-2 text-right">{t('market.quality', undefined, game.locale)}</th>
                  <th className="px-3 py-2 text-right">{t('market.share', undefined, game.locale)}</th>
                  <th className="px-3 py-2 text-right">{t('market.trend', undefined, game.locale)}</th>
                  <th className="px-3 py-2 text-right">{t('market.nextLaunch', undefined, game.locale)}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dc-border/60 font-mono">
                {leaderboard.map((row, idx) => {
                  const rawDelta = row.sharePct - row.prevSharePct;
                  const delta = Math.abs(rawDelta) < 0.05 ? 0 : rawDelta;
                  const isSelected = !row.isPlayer && selectedRival?.id === row.id;
                  return (
                    <tr
                      key={row.id}
                      onClick={() => !row.isPlayer && setSelectedRivalId(row.id)}
                      className={`transition ${
                        row.isPlayer
                          ? 'bg-dc-money/10'
                          : isSelected
                            ? 'cursor-pointer bg-dc-active'
                            : 'cursor-pointer hover:bg-dc-active/40'
                      }`}
                    >
                      <td className="px-2.5 py-2 text-dc-muted">{idx + 1}</td>
                      <td className="px-2.5 py-2 font-sans">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: row.color }}
                          />
                          <span className="font-semibold text-dc-text">{row.name}</span>
                          {row.isPlayer && (
                            <span className="rounded bg-dc-money/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-dc-money">
                              {t('market.playerBadge', undefined, game.locale)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-dc-muted">{row.modelName}</td>
                      <td className="px-2.5 py-2 text-right text-dc-compute">
                        {row.quality.toFixed(1)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-semibold text-dc-text">
                        {formatPercent(row.sharePct, game.locale, 1)}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        <span
                          className={`inline-flex items-center gap-0.5 ${
                            delta > 0.05
                              ? 'text-dc-money'
                              : delta < -0.05
                                ? 'text-dc-danger'
                                : 'text-dc-muted'
                          }`}
                        >
                          {delta > 0.05 ? (
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          ) : delta < -0.05 ? (
                            <ArrowDownRight className="h-3.5 w-3.5" />
                          ) : (
                            <Minus className="h-3.5 w-3.5" />
                          )}
                          {delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-dc-muted">
                        {row.nextLaunchDays !== null ? `${row.nextLaunchDays}d` : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Rival detail card */}
          {selectedRival && (
            <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-3.5 lg:col-span-4">
              <div className="flex items-center gap-2.5 border-b border-dc-border pb-2.5">
                <span
                  className="h-4 w-4 rounded"
                  style={{ backgroundColor: selectedRivalColor }}
                />
                <div>
                  <h4 className="text-sm font-bold text-dc-text">{selectedRival.name}</h4>
                  <p className="font-mono text-[11px] text-dc-muted">
                    {selectedRival.modelName} ·{' '}
                    {t(`ai.specialty.${selectedRival.specialty}`, undefined, game.locale)}
                  </p>
                </div>
              </div>

              <div className="mt-3 space-y-2.5">
                <StatBar
                  label={t('market.quality', undefined, game.locale)}
                  valueText={`${selectedRival.quality.toFixed(1)}/100`}
                  percent={selectedRival.quality}
                  colorClass="bg-dc-compute"
                />
                <StatBar
                  label={tr('clients.reputation', 'Reputación', 'Reputation', undefined, game.locale)}
                  valueText={`${Math.round(selectedRival.reputation)}/100`}
                  percent={selectedRival.reputation}
                  colorClass="bg-dc-ai"
                />
                <StatBar
                  label={tr('market.priceIndex', 'Índice de precios', 'Price index', undefined, game.locale)}
                  valueText={`${Math.round(selectedRival.priceIndex)}/100`}
                  percent={selectedRival.priceIndex}
                  colorClass="bg-dc-energy"
                />
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="rounded-lg border border-dc-border/70 bg-dc-surface px-2.5 py-2">
                  <span className="block text-[9px] uppercase text-dc-muted">
                    {t('market.share', undefined, game.locale)}
                  </span>
                  <span className="text-sm font-semibold text-dc-text">
                    {formatPercent(selectedRival.marketSharePct, game.locale, 1)}
                  </span>
                </div>
                <div className="rounded-lg border border-dc-border/70 bg-dc-surface px-2.5 py-2">
                  <span className="block text-[9px] uppercase text-dc-muted">
                    {t('market.nextLaunch', undefined, game.locale)}
                  </span>
                  <span className="text-sm font-semibold text-dc-energy">
                    {selectedRival.launchCountdownDays}d
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
