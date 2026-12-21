import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  GraduationCap,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  TrendingUp,
  UserCog,
  UserMinus,
  UserPlus,
  Users,
  Gift,
} from 'lucide-react';
import {
  FACILITY_DEFINITIONS,
  getEmployeeRoleDef,
  getEmployeeSeniorityDef,
  getFacilityDefById,
} from '@/data';
import { formatCurrencyEUR, t } from '@/i18n';
import { SIM_CONSTANTS } from '@/sim/contracts';
import type { FacilityId } from '@/sim/types';
import { useGameStore } from '../store/GameStoreContext';
import { ModalShell } from './ModalShell';
import { StatBar } from './StatBar';

type StaffTab = 'team' | 'hiring' | 'automation';

function StarRating({ count }: { count: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${count}/5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`h-3 w-3 ${
            n <= count ? 'fill-dc-energy text-dc-energy' : 'text-dc-border'
          }`}
        />
      ))}
    </span>
  );
}

export function StaffPanel() {
  const game = useGameStore((s) => s.game);
  const closeModal = useGameStore((s) => s.closeModal);
  const dispatchAction = useGameStore((s) => s.dispatchAction);

  const [tab, setTab] = useState<StaffTab>('team');
  const [hireFacilityId, setHireFacilityId] = useState<FacilityId>(game.activeFacilityId);
  const [confirmFireId, setConfirmFireId] = useState<string | null>(null);

  // Automation enqueue form state
  const [orderTemplateId, setOrderTemplateId] = useState<string>(game.templates[0]?.id ?? '');
  const [orderFacilityId, setOrderFacilityId] = useState<FacilityId>(game.activeFacilityId);
  const [orderRackId, setOrderRackId] = useState<string>(() => {
    return (
      game.racks.find((r) => r.facilityId === game.activeFacilityId)?.id ??
      game.racks[0]?.id ??
      ''
    );
  });
  const [orderQuantity, setOrderQuantity] = useState<number>(1);
  const [orderBuyMissing, setOrderBuyMissing] = useState<boolean>(true);

  const unlockedFacilities = useMemo(
    () => FACILITY_DEFINITIONS.filter((def) => game.facilities[def.id].unlocked),
    [game.facilities],
  );

  const monthlyPayroll = useMemo(
    () => game.employees.reduce((sum, emp) => sum + emp.monthlySalaryEur, 0),
    [game.employees],
  );

  const racksForOrderFacility = useMemo(
    () => game.racks.filter((r) => r.facilityId === orderFacilityId),
    [game.racks, orderFacilityId],
  );

  const effectiveOrderRackId = racksForOrderFacility.some((r) => r.id === orderRackId)
    ? orderRackId
    : racksForOrderFacility[0]?.id ?? '';

  const effectiveTemplateId = game.templates.some((tpl) => tpl.id === orderTemplateId)
    ? orderTemplateId
    : game.templates[0]?.id ?? '';

  const hasAutoBuildUnlocked =
    game.research.unlockedNodeIds.includes('auto_batch_assembly') ||
    game.employees.some((e) => e.role === 'hardware_eng');

  const canRefreshPool = game.economy.balanceEur >= SIM_CONSTANTS.CANDIDATE_REFRESH_FEE_EUR;
  const riskCount = game.employees.filter((e) => e.resignationWarningDays > 0).length;

  const tabs: Array<{ id: StaffTab; label: string; icon: typeof Users }> = [
    {
      id: 'team',
      label: `${t('staff.tab.team', undefined, game.locale)} (${game.employees.length})`,
      icon: Users,
    },
    {
      id: 'hiring',
      label: `${t('staff.tab.hiring', undefined, game.locale)} (${game.candidatePool.length})`,
      icon: UserPlus,
    },
    {
      id: 'automation',
      label: `${t('staff.tab.automation', undefined, game.locale)} (${game.automation.buildQueue.length})`,
      icon: Bot,
    },
  ];

  const handleEnqueueBuild = () => {
    if (!effectiveTemplateId || !effectiveOrderRackId) return;
    const qty = Math.max(1, Math.min(20, Math.floor(orderQuantity || 1)));
    dispatchAction({
      type: 'ENQUEUE_AUTO_BUILD',
      templateId: effectiveTemplateId,
      facilityId: orderFacilityId,
      targetRackId: effectiveOrderRackId,
      quantity: qty,
      buyMissingParts: orderBuyMissing,
    });
  };

  return (
    <ModalShell
      title={t('staff.title', undefined, game.locale)}
      subtitle={`${t('staff.payrollSummary', { amount: formatCurrencyEUR(monthlyPayroll, game.locale) }, game.locale)} · ${formatCurrencyEUR(game.economy.balanceEur, game.locale)}`}
      icon={<UserCog className="h-4 w-4 text-dc-compute" />}
      size="full"
      onClose={closeModal}
      headerActions={
        riskCount > 0 ? (
          <span className="flex items-center gap-1 rounded-lg border border-dc-danger/50 bg-dc-danger/15 px-2.5 py-1 text-[11px] font-semibold text-dc-danger">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>{riskCount}</span>
          </span>
        ) : undefined
      }
    >
      {/* Tabs */}
      <div className="mb-4 flex flex-wrap gap-1 rounded-lg border border-dc-border bg-dc-bg/75 p-1">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                active
                  ? 'bg-dc-active text-dc-text ring-1 ring-dc-compute/40'
                  : 'text-dc-muted hover:text-dc-text'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TEAM TAB */}
      {tab === 'team' && (
        <div className="space-y-3">
          {game.employees.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-dc-border bg-dc-bg/40 p-10 text-center">
              <Users className="h-8 w-8 text-dc-muted" />
              <p className="max-w-md text-xs text-dc-muted">
                {t('staff.emptyTeam', undefined, game.locale)}
              </p>
              <button
                type="button"
                onClick={() => setTab('hiring')}
                className="flex items-center gap-1.5 rounded-lg bg-dc-compute px-4 py-2 text-xs font-semibold text-dc-bg hover:brightness-110"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>{t('staff.tab.hiring', undefined, game.locale)}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {game.employees.map((emp) => {
                const roleDef = getEmployeeRoleDef(emp.role);
                const senDef = getEmployeeSeniorityDef(emp.seniority);
                const severance = Math.round(
                  emp.monthlySalaryEur * SIM_CONSTANTS.SEVERANCE_PAY_RATIO,
                );
                const productivityPct = Math.round(emp.productivity * 100);
                const canBonus = game.economy.balanceEur >= SIM_CONSTANTS.DEFAULT_BONUS_EUR;
                const canTrain =
                  emp.trainingCourseDaysLeft <= 0 &&
                  game.economy.balanceEur >= SIM_CONSTANTS.TRAINING_COURSE_COST_EUR;
                const isConfirmingFire = confirmFireId === emp.id;

                return (
                  <div
                    key={emp.id}
                    className={`rounded-xl border bg-dc-bg/70 p-4 ${
                      emp.resignationWarningDays > 0
                        ? 'border-dc-danger/60 bg-dc-danger/5'
                        : 'border-dc-border'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-sm font-semibold text-dc-text">
                            {emp.name}
                          </h3>
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{
                              backgroundColor: `${roleDef.color}26`,
                              color: roleDef.color,
                              border: `1px solid ${roleDef.color}66`,
                            }}
                          >
                            {t(roleDef.nameKey, undefined, game.locale)}
                          </span>
                          <span className="rounded bg-dc-active px-1.5 py-0.5 font-mono text-[10px] text-dc-muted">
                            {t(senDef.nameKey, undefined, game.locale)}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <StarRating count={emp.stars} />
                          <span className="font-mono text-[11px] font-semibold text-dc-money">
                            {formatCurrencyEUR(emp.monthlySalaryEur, game.locale)}
                            {t('common.perMonth', undefined, game.locale)}
                          </span>
                          {emp.trainingCourseDaysLeft > 0 && (
                            <span className="inline-flex items-center gap-1 rounded bg-dc-compute/15 px-1.5 py-0.5 text-[10px] text-dc-compute">
                              <GraduationCap className="h-3 w-3" />
                              {t(
                                'staff.trainingCourse',
                                { days: emp.trainingCourseDaysLeft },
                                game.locale,
                              )}
                            </span>
                          )}
                          {emp.resignationWarningDays > 0 && (
                            <span className="inline-flex items-center gap-1 rounded bg-dc-danger/20 px-1.5 py-0.5 text-[10px] font-semibold text-dc-danger">
                              <AlertTriangle className="h-3 w-3" />
                              {t(
                                'staff.resignationRisk',
                                { days: emp.resignationWarningDays },
                                game.locale,
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Attribute bars */}
                    <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
                      <StatBar
                        label={t('staff.experience', undefined, game.locale)}
                        valueText={`${Math.round(emp.experience)}%`}
                        percent={emp.experience}
                        colorClass="bg-dc-compute"
                        heightClass="h-1.5"
                      />
                      <StatBar
                        label={t('staff.productivity', undefined, game.locale)}
                        valueText={`${productivityPct}%`}
                        percent={Math.min(100, (emp.productivity / 1.6) * 100)}
                        colorClass="bg-dc-ai"
                        heightClass="h-1.5"
                      />
                      <StatBar
                        label={t('staff.motivation', undefined, game.locale)}
                        valueText={`${Math.round(emp.motivation)}%`}
                        percent={emp.motivation}
                        colorClass={
                          emp.motivation < 35
                            ? 'bg-dc-danger'
                            : emp.motivation < 65
                              ? 'bg-dc-energy'
                              : 'bg-dc-money'
                        }
                        heightClass="h-1.5"
                      />
                      <StatBar
                        label={t('staff.loyalty', undefined, game.locale)}
                        valueText={`${Math.round(emp.loyalty)}%`}
                        percent={emp.loyalty}
                        colorClass={
                          emp.loyalty < 30
                            ? 'bg-dc-danger'
                            : emp.loyalty < 60
                              ? 'bg-dc-energy'
                              : 'bg-dc-compute'
                        }
                        heightClass="h-1.5"
                      />
                      <div className="col-span-2">
                        <StatBar
                          label={t('staff.salary', undefined, game.locale)}
                          valueText={`${formatCurrencyEUR(emp.monthlySalaryEur, game.locale)}${t('common.perMonth', undefined, game.locale)}`}
                          percent={Math.min(100, (emp.monthlySalaryEur / Math.max(1, roleDef.baseSalaryMaxEur * 1.25)) * 100)}
                          colorClass="bg-dc-energy"
                          heightClass="h-1.5"
                        />
                      </div>
                    </div>

                    {/* Assignments */}
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label className="text-[10px] text-dc-muted">
                        <span className="mb-1 block">{t('staff.assignedFacility', undefined, game.locale)}</span>
                        <select
                          value={emp.assignedFacilityId}
                          onChange={(e) =>
                            dispatchAction({
                              type: 'ASSIGN_EMPLOYEE_FACILITY',
                              employeeId: emp.id,
                              facilityId: e.target.value as FacilityId,
                            })
                          }
                          className="w-full rounded-lg border border-dc-border bg-dc-surface px-2.5 py-1.5 text-xs text-dc-text outline-none focus:border-dc-compute"
                        >
                          {unlockedFacilities.map((fac) => (
                            <option key={fac.id} value={fac.id}>
                              {t(fac.nameKey, undefined, game.locale)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-[10px] text-dc-muted">
                        <span className="mb-1 block">{t('staff.assignedProject', undefined, game.locale)}</span>
                        <select
                          value={emp.assignedProjectId ?? ''}
                          onChange={(e) =>
                            dispatchAction({
                              type: 'ASSIGN_EMPLOYEE_PROJECT',
                              employeeId: emp.id,
                              projectId: e.target.value || null,
                            })
                          }
                          className="w-full rounded-lg border border-dc-border bg-dc-surface px-2.5 py-1.5 text-xs text-dc-text outline-none focus:border-dc-ai"
                        >
                          <option value="">{t('staff.noProject', undefined, game.locale)}</option>
                          {game.models.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.size})
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {/* Actions */}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-dc-border/60 pt-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={!canBonus}
                          onClick={() =>
                            dispatchAction({
                              type: 'GIVE_EMPLOYEE_BONUS',
                              employeeId: emp.id,
                              amountEur: SIM_CONSTANTS.DEFAULT_BONUS_EUR,
                            })
                          }
                          className="flex items-center gap-1 rounded-md border border-dc-money/40 bg-dc-money/10 px-2 py-1 text-[10px] font-medium text-dc-money hover:bg-dc-money/20 disabled:opacity-40"
                        >
                          <Gift className="h-3 w-3" />
                          <span>
                            {t(
                              'staff.bonus',
                              {
                                amount: formatCurrencyEUR(
                                  SIM_CONSTANTS.DEFAULT_BONUS_EUR,
                                  game.locale,
                                ),
                              },
                              game.locale,
                            )}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            dispatchAction({
                              type: 'RAISE_EMPLOYEE_SALARY',
                              employeeId: emp.id,
                            })
                          }
                          className="flex items-center gap-1 rounded-md border border-dc-energy/40 bg-dc-energy/10 px-2 py-1 text-[10px] font-medium text-dc-energy hover:bg-dc-energy/20"
                        >
                          <TrendingUp className="h-3 w-3" />
                          <span>{t('staff.raise', undefined, game.locale)}</span>
                        </button>
                        <button
                          type="button"
                          disabled={!canTrain}
                          onClick={() =>
                            dispatchAction({
                              type: 'TRAIN_EMPLOYEE',
                              employeeId: emp.id,
                            })
                          }
                          className="flex items-center gap-1 rounded-md border border-dc-compute/40 bg-dc-compute/10 px-2 py-1 text-[10px] font-medium text-dc-compute hover:bg-dc-compute/20 disabled:opacity-40"
                        >
                          <GraduationCap className="h-3 w-3" />
                          <span>
                            {t(
                              'staff.train',
                              {
                                cost: formatCurrencyEUR(
                                  SIM_CONSTANTS.TRAINING_COURSE_COST_EUR,
                                  game.locale,
                                ),
                                days: SIM_CONSTANTS.TRAINING_COURSE_DAYS,
                              },
                              game.locale,
                            )}
                          </span>
                        </button>
                      </div>

                      {!isConfirmingFire ? (
                        <button
                          type="button"
                          onClick={() => setConfirmFireId(emp.id)}
                          title={t(
                            'staff.severance',
                            { amount: formatCurrencyEUR(severance, game.locale) },
                            game.locale,
                          )}
                          className="flex items-center gap-1 rounded-md border border-dc-border bg-dc-surface px-2 py-1 text-[10px] text-dc-muted transition hover:border-dc-danger/60 hover:text-dc-danger"
                        >
                          <UserMinus className="h-3 w-3" />
                          <span>{t('staff.fire', undefined, game.locale)}</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setConfirmFireId(null)}
                            className="rounded border border-dc-border px-2 py-1 text-[10px] text-dc-muted hover:text-dc-text"
                          >
                            {t('common.cancel', undefined, game.locale)}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              dispatchAction({
                                type: 'FIRE_EMPLOYEE',
                                employeeId: emp.id,
                              });
                              setConfirmFireId(null);
                            }}
                            className="rounded bg-dc-danger px-2 py-1 text-[10px] font-semibold text-white hover:brightness-110"
                          >
                            {t(
                              'staff.fireConfirm',
                              { severance: formatCurrencyEUR(severance, game.locale) },
                              game.locale,
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* HIRING TAB */}
      {tab === 'hiring' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-dc-border bg-dc-bg/70 p-3.5">
            <label className="text-xs text-dc-muted">
              <span className="mb-1 block">{t('staff.hireIntoFacility', undefined, game.locale)}</span>
              <select
                value={hireFacilityId}
                onChange={(e) => setHireFacilityId(e.target.value as FacilityId)}
                className="min-w-[200px] rounded-lg border border-dc-border bg-dc-surface px-3 py-1.5 text-xs text-dc-text outline-none focus:border-dc-compute"
              >
                {unlockedFacilities.map((fac) => (
                  <option key={fac.id} value={fac.id}>
                    {t(fac.nameKey, undefined, game.locale)}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-[11px] text-dc-muted">
                {t('staff.nextRefresh', { day: game.candidateRefreshDay }, game.locale)}
              </span>
              <button
                type="button"
                disabled={!canRefreshPool}
                onClick={() => dispatchAction({ type: 'REFRESH_CANDIDATES' })}
                className="flex items-center gap-1.5 rounded-lg border border-dc-compute/50 bg-dc-compute/15 px-3 py-1.5 text-xs font-semibold text-dc-compute transition hover:bg-dc-compute/25 disabled:opacity-40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>
                  {t(
                    'staff.refreshCandidates',
                    {
                      fee: formatCurrencyEUR(
                        SIM_CONSTANTS.CANDIDATE_REFRESH_FEE_EUR,
                        game.locale,
                      ),
                    },
                    game.locale,
                  )}
                </span>
              </button>
            </div>
          </div>

          {game.candidatePool.length === 0 ? (
            <div className="rounded-xl border border-dashed border-dc-border bg-dc-bg/40 p-10 text-center text-xs text-dc-muted">
              {t('staff.noCandidates', undefined, game.locale)}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {game.candidatePool.map((cand) => {
                const roleDef = getEmployeeRoleDef(cand.role);
                const senDef = getEmployeeSeniorityDef(cand.seniority);
                const affordable = game.economy.balanceEur >= cand.hiringFeeEur;

                return (
                  <div
                    key={cand.id}
                    className="flex flex-col justify-between rounded-xl border border-dc-border bg-dc-bg/70 p-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="truncate text-sm font-semibold text-dc-text">
                            {cand.name}
                          </h4>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                              style={{
                                backgroundColor: `${roleDef.color}26`,
                                color: roleDef.color,
                                border: `1px solid ${roleDef.color}66`,
                              }}
                            >
                              {t(roleDef.nameKey, undefined, game.locale)}
                            </span>
                            <span className="rounded bg-dc-active px-1.5 py-0.5 font-mono text-[10px] text-dc-muted">
                              {t(senDef.nameKey, undefined, game.locale)}
                            </span>
                          </div>
                        </div>
                        <StarRating count={cand.stars} />
                      </div>

                      <p className="mt-2 text-[11px] leading-relaxed text-dc-muted">
                        {t(roleDef.descriptionKey, undefined, game.locale)}
                      </p>

                      <div className="mt-3 grid grid-cols-3 gap-2 font-mono text-[11px]">
                        <div className="rounded-lg border border-dc-border/60 bg-dc-surface/70 px-2 py-1.5">
                          <span className="block text-[9px] uppercase text-dc-muted">XP</span>
                          <span className="text-dc-compute">{Math.round(cand.experience)}%</span>
                        </div>
                        <div className="rounded-lg border border-dc-border/60 bg-dc-surface/70 px-2 py-1.5">
                          <span className="block text-[9px] uppercase text-dc-muted">
                            {t('staff.productivity', undefined, game.locale).slice(0, 5)}
                          </span>
                          <span className="text-dc-ai">{Math.round(cand.productivity * 100)}%</span>
                        </div>
                        <div className="rounded-lg border border-dc-border/60 bg-dc-surface/70 px-2 py-1.5">
                          <span className="block text-[9px] uppercase text-dc-muted">
                            {t('common.perMonth', undefined, game.locale)}
                          </span>
                          <span className="text-dc-energy">
                            {formatCurrencyEUR(cand.monthlySalaryEur, game.locale)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-dc-border/60 pt-3">
                      <div className="font-mono text-[10px] text-dc-muted">
                        <span className="block text-dc-money">
                          {t(
                            'staff.hiringFee',
                            { fee: formatCurrencyEUR(cand.hiringFeeEur, game.locale) },
                            game.locale,
                          )}
                        </span>
                        <span>
                          {t('staff.expiresDay', { day: cand.expiresAtDay }, game.locale)}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={!affordable}
                        onClick={() =>
                          dispatchAction({
                            type: 'HIRE_EMPLOYEE',
                            candidateId: cand.id,
                            assignedFacilityId: hireFacilityId,
                          })
                        }
                        className="flex items-center gap-1 rounded-lg bg-dc-money px-3 py-1.5 text-xs font-semibold text-dc-bg hover:brightness-110 disabled:opacity-40"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>{t('staff.hire', undefined, game.locale)}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* AUTOMATION TAB */}
      {tab === 'automation' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Policy settings */}
          <div className="space-y-4 rounded-xl border border-dc-border bg-dc-bg/70 p-4 lg:col-span-5">
            <h3 className="flex items-center gap-2 text-xs font-semibold text-dc-text">
              <Bot className="h-4 w-4 text-dc-compute" />
              <span>{t('staff.auto.title', undefined, game.locale)}</span>
            </h3>

            {/* Auto-repair toggle */}
            <div className="flex items-start justify-between gap-3 rounded-lg border border-dc-border bg-dc-surface p-3">
              <div>
                <span className="block text-xs font-medium text-dc-text">
                  {t('staff.auto.autoRepair', undefined, game.locale)}
                </span>
                <span className="mt-0.5 block text-[11px] text-dc-muted">
                  {t('staff.auto.autoRepairDesc', undefined, game.locale)}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={game.automation.autoRepairEnabled}
                onClick={() =>
                  dispatchAction({
                    type: 'SET_AUTOMATION_SETTINGS',
                    settings: {
                      autoRepairEnabled: !game.automation.autoRepairEnabled,
                    },
                  })
                }
                className={`relative h-6 w-11 shrink-0 rounded-full border transition ${
                  game.automation.autoRepairEnabled
                    ? 'border-dc-money bg-dc-money/30'
                    : 'border-dc-border bg-dc-bg'
                }`}
              >
                <span
                  className={`block h-4 w-4 rounded-full transition-transform ${
                    game.automation.autoRepairEnabled
                      ? 'translate-x-5 bg-dc-money'
                      : 'translate-x-1 bg-dc-muted'
                  }`}
                />
              </button>
            </div>

            {/* Auto-maintain threshold */}
            <div className="rounded-lg border border-dc-border bg-dc-surface p-3">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-dc-text">
                  {t('staff.auto.maintainThreshold', undefined, game.locale)}
                </span>
                <span className="font-mono font-semibold text-dc-energy">
                  {game.automation.autoMaintainThreshold === 0
                    ? t('staff.auto.maintainThresholdDisabled', undefined, game.locale)
                    : `${game.automation.autoMaintainThreshold}%`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={95}
                step={5}
                value={game.automation.autoMaintainThreshold}
                onChange={(e) =>
                  dispatchAction({
                    type: 'SET_AUTOMATION_SETTINGS',
                    settings: {
                      autoMaintainThreshold: Number(e.target.value),
                    },
                  })
                }
                className="w-full accent-dc-energy"
              />
            </div>

            {/* Daily budget */}
            <div className="rounded-lg border border-dc-border bg-dc-surface p-3">
              <label className="block text-xs">
                <span className="mb-1.5 block font-medium text-dc-text">
                  {t('staff.auto.dailyBudget', undefined, game.locale)}
                </span>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={game.automation.dailyAutoBudgetEur}
                  onChange={(e) =>
                    dispatchAction({
                      type: 'SET_AUTOMATION_SETTINGS',
                      settings: {
                        dailyAutoBudgetEur: Math.max(0, Number(e.target.value) || 0),
                      },
                    })
                  }
                  className="w-full rounded-lg border border-dc-border bg-dc-bg px-3 py-1.5 font-mono text-xs text-dc-text outline-none focus:border-dc-compute"
                />
              </label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[1000, 5000, 10000, 25000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      dispatchAction({
                        type: 'SET_AUTOMATION_SETTINGS',
                        settings: { dailyAutoBudgetEur: preset },
                      })
                    }
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] transition ${
                      game.automation.dailyAutoBudgetEur === preset
                        ? 'border-dc-compute bg-dc-compute/20 text-dc-compute'
                        : 'border-dc-border bg-dc-bg text-dc-muted hover:text-dc-text'
                    }`}
                  >
                    {formatCurrencyEUR(preset, game.locale)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Auto-build queue */}
          <div className="space-y-4 rounded-xl border border-dc-border bg-dc-bg/70 p-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-dc-text">
                {t('staff.auto.buildQueue', undefined, game.locale)}
              </h3>
              {!hasAutoBuildUnlocked && (
                <span className="rounded bg-dc-energy/15 px-2 py-0.5 text-[10px] text-dc-energy">
                  {t('staff.auto.buildQueueHint', undefined, game.locale)}
                </span>
              )}
            </div>

            {game.templates.length === 0 ? (
              <div className="rounded-lg border border-dashed border-dc-border p-4 text-xs text-dc-muted">
                {t('staff.auto.noTemplates', undefined, game.locale)}
              </div>
            ) : (
              <div className="space-y-3 rounded-lg border border-dc-border bg-dc-surface p-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="text-[11px] text-dc-muted">
                    <span className="mb-1 block">{t('staff.auto.template', undefined, game.locale)}</span>
                    <select
                      value={effectiveTemplateId}
                      onChange={(e) => setOrderTemplateId(e.target.value)}
                      className="w-full rounded-lg border border-dc-border bg-dc-bg px-2.5 py-1.5 text-xs text-dc-text"
                    >
                      {game.templates.map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.name} ({tpl.stats.rackUnits}U)
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[11px] text-dc-muted">
                    <span className="mb-1 block">{t('staff.assignedFacility', undefined, game.locale)}</span>
                    <select
                      value={orderFacilityId}
                      onChange={(e) => setOrderFacilityId(e.target.value as FacilityId)}
                      className="w-full rounded-lg border border-dc-border bg-dc-bg px-2.5 py-1.5 text-xs text-dc-text"
                    >
                      {unlockedFacilities.map((fac) => (
                        <option key={fac.id} value={fac.id}>
                          {t(fac.nameKey, undefined, game.locale)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[11px] text-dc-muted">
                    <span className="mb-1 block">{t('staff.auto.targetRack', undefined, game.locale)}</span>
                    <select
                      value={effectiveOrderRackId}
                      onChange={(e) => setOrderRackId(e.target.value)}
                      className="w-full rounded-lg border border-dc-border bg-dc-bg px-2.5 py-1.5 text-xs text-dc-text"
                    >
                      {racksForOrderFacility.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label} ({r.capacityU}U)
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[11px] text-dc-muted">
                    <span className="mb-1 block">{t('staff.auto.quantity', undefined, game.locale)}</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={orderQuantity}
                      onChange={(e) =>
                        setOrderQuantity(Math.max(1, Math.min(20, Number(e.target.value) || 1)))
                      }
                      className="w-full rounded-lg border border-dc-border bg-dc-bg px-2.5 py-1.5 font-mono text-xs text-dc-text"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-dc-muted">
                    <input
                      type="checkbox"
                      checked={orderBuyMissing}
                      onChange={(e) => setOrderBuyMissing(e.target.checked)}
                      className="accent-dc-compute"
                    />
                    <span>{t('staff.auto.buyMissingParts', undefined, game.locale)}</span>
                  </label>
                  <button
                    type="button"
                    disabled={!effectiveTemplateId || !effectiveOrderRackId}
                    onClick={handleEnqueueBuild}
                    className="flex items-center gap-1.5 rounded-lg bg-dc-compute px-3 py-1.5 text-xs font-semibold text-dc-bg hover:brightness-110 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('staff.auto.enqueue', undefined, game.locale)}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Active queue list */}
            {game.automation.buildQueue.length === 0 ? (
              <div className="rounded-lg border border-dashed border-dc-border bg-dc-bg/40 p-6 text-center text-xs text-dc-muted">
                {t('staff.auto.noOrders', undefined, game.locale)}
              </div>
            ) : (
              <div className="space-y-2">
                {game.automation.buildQueue.map((order) => {
                  const tpl = game.templates.find((item) => item.id === order.templateId);
                  const rack = game.racks.find((item) => item.id === order.targetRackId);
                  const facDef = getFacilityDefById(order.facilityId);
                  return (
                    <div
                      key={order.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-dc-border bg-dc-surface px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-dc-text">
                          {tpl?.name ?? order.templateId}
                        </div>
                        <div className="font-mono text-[10px] text-dc-muted">
                          {t(facDef.nameKey, undefined, game.locale)} ·{' '}
                          {rack?.label ?? order.targetRackId} ·{' '}
                          {t('staff.auto.remaining', { count: order.remainingCount }, game.locale)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          dispatchAction({
                            type: 'CANCEL_AUTO_BUILD',
                            orderId: order.id,
                          })
                        }
                        title={t('staff.auto.cancelOrder', undefined, game.locale)}
                        className="flex items-center gap-1 rounded-md border border-dc-border bg-dc-bg px-2 py-1 text-[10px] text-dc-muted hover:border-dc-danger/60 hover:text-dc-danger"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>{t('common.cancel', undefined, game.locale)}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </ModalShell>
  );
}
