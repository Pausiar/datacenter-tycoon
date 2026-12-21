import type { GameState, LoanOfferDef } from '@/sim/types';

export const LOAN_OFFERS: readonly LoanOfferDef[] = [
  {
    id: 'loan_starter',
    nameKey: 'finance.loans.offer.starter.name',
    descriptionKey: 'finance.loans.offer.starter.desc',
    principalEur: 10000,
    interestRate: 0.1,
    termDays: 20,
  },
  {
    id: 'loan_expansion',
    nameKey: 'finance.loans.offer.expansion.name',
    descriptionKey: 'finance.loans.offer.expansion.desc',
    principalEur: 25000,
    interestRate: 0.14,
    termDays: 30,
    minReputation: 28,
    requiresFirstModel: true,
  },
  {
    id: 'loan_scale',
    nameKey: 'finance.loans.offer.scale.name',
    descriptionKey: 'finance.loans.offer.scale.desc',
    principalEur: 60000,
    interestRate: 0.18,
    termDays: 45,
    minReputation: 45,
    requiresSecondFacility: true,
  },
] as const;

const LOAN_OFFER_MAP = new Map<string, LoanOfferDef>(
  LOAN_OFFERS.map((offer) => [offer.id, offer]),
);

export function getLoanOfferById(id: string): LoanOfferDef | undefined {
  return LOAN_OFFER_MAP.get(id);
}

export function computeLoanTerms(offer: LoanOfferDef): {
  totalRepayEur: number;
  dailyInstallmentEur: number;
} {
  const totalRepayEur = Math.round(offer.principalEur * (1 + offer.interestRate) * 100) / 100;
  const dailyInstallmentEur = Math.round((totalRepayEur / offer.termDays) * 100) / 100;
  return { totalRepayEur, dailyInstallmentEur };
}

export function isLoanOfferEligible(state: GameState, offer: LoanOfferDef): boolean {
  const hasRep = offer.minReputation !== undefined && state.reputation >= offer.minReputation;
  const hasFirstModel = Boolean(offer.requiresFirstModel && state.flags.firstModelPublished);
  const hasSecondFacility = Boolean(
    offer.requiresSecondFacility &&
      (state.flags.secondFacilityUnlocked || state.facilities['nave-b1'].unlocked),
  );

  if (
    offer.minReputation === undefined &&
    !offer.requiresFirstModel &&
    !offer.requiresSecondFacility
  ) {
    return true;
  }

  return hasRep || hasFirstModel || hasSecondFacility;
}
