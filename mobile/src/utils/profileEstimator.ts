// mobile/src/utils/profileEstimator.ts
import { ExtractedTransaction, OnboardingDraft } from '../store/onboardingStore';

export type FieldConfidence = 'detected' | 'estimated' | 'missing';

export interface EstimatedProfileDraft {
  currency: string;
  monthly_income: number;
  additional_income: number;
  primary_income_source: string;
  estimated_expenses: OnboardingDraft['estimated_expenses'];
  monthly_debt_repayment: number;
  detected_savings_transfer: number;
  suggested_goals: string[];
  suggested_challenges: string[];
  field_confidence: {
    monthly_income: FieldConfidence;
    additional_income: FieldConfidence;
    estimated_expenses: FieldConfidence;
    monthly_debt_repayment: FieldConfidence;
    current_savings: FieldConfidence;
  };
}

const CAT_TO_BUCKET: Record<string, keyof OnboardingDraft['estimated_expenses']> = {
  Housing: 'housing',
  Groceries: 'groceries',
  'Food & Dining': 'groceries',
  Transportation: 'transportation',
  'Utilities & Bills': 'utilities',
  Shopping: 'shopping',
  Entertainment: 'entertainment',
  Subscriptions: 'subscriptions',
  Healthcare: 'healthcare',
  Other: 'other',
};

export function estimateProfileFromTransactions(
  txns: ExtractedTransaction[],
  currency = 'INR'
): EstimatedProfileDraft {
  let salaryIncome = 0;
  let otherIncome = 0;
  let debtRepayment = 0;
  let savingsTransfer = 0;
  let hasSalary = false;

  const buckets: OnboardingDraft['estimated_expenses'] = {
    housing: 0,
    groceries: 0,
    transportation: 0,
    utilities: 0,
    shopping: 0,
    entertainment: 0,
    subscriptions: 0,
    healthcare: 0,
    other: 0,
  };

  for (const t of txns) {
    const amt = Math.abs(Number(t.amount) || 0);
    const desc = (t.description || '').toLowerCase();
    if (t.type === 'income') {
      if (t.category === 'Salary & Income' || desc.includes('salary') || desc.includes('payroll')) {
        salaryIncome += amt;
        hasSalary = true;
      } else {
        otherIncome += amt;
      }
    } else if (t.category === 'Debt & EMI') {
      debtRepayment += amt;
    } else if (t.category === 'Transfers & Savings') {
      savingsTransfer += amt;
    } else {
      const b = CAT_TO_BUCKET[t.category] || 'other';
      buckets[b] = Math.round(buckets[b] + amt);
    }
  }

  if (salaryIncome === 0 && otherIncome > 0) {
    salaryIncome = otherIncome;
    otherIncome = 0;
  }

  const totalExp = Object.values(buckets).reduce((s, v) => s + v, 0) + debtRepayment;
  const totalInc = salaryIncome + otherIncome;
  const goals = ['Build savings'];
  const challenges: string[] = [];
  if (totalInc > 0 && totalExp > totalInc * 0.85) {
    goals.push('Reduce unnecessary spending');
    challenges.push('Spending more than planned');
  }
  if (debtRepayment > 0) goals.push('Reduce debt');
  if (buckets.subscriptions > 0) goals.push('Manage monthly expenses');
  if (challenges.length === 0) challenges.push('Not knowing how to allocate a paycheck');

  return {
    currency,
    monthly_income: Math.round(salaryIncome),
    additional_income: Math.round(otherIncome),
    primary_income_source: hasSalary ? 'Salary' : salaryIncome > 0 ? 'Freelance' : 'Other',
    estimated_expenses: buckets,
    monthly_debt_repayment: Math.round(debtRepayment),
    detected_savings_transfer: Math.round(savingsTransfer),
    suggested_goals: goals,
    suggested_challenges: challenges,
    field_confidence: {
      monthly_income: hasSalary ? 'detected' : salaryIncome > 0 ? 'estimated' : 'missing',
      additional_income: otherIncome > 0 ? 'detected' : 'missing',
      estimated_expenses: Object.values(buckets).some((v) => v > 0) ? 'detected' : 'missing',
      monthly_debt_repayment: debtRepayment > 0 ? 'detected' : 'missing',
      current_savings: savingsTransfer > 0 ? 'estimated' : 'missing',
    },
  };
}
