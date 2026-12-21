// mobile/src/store/onboardingStore.ts
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest } from '../services/api';
import { User } from './authStore';

export interface ExtractedTransaction {
  temp_id: string;
  txn_date: string;
  description: string;
  amount: number;
  type: 'income' | 'expense';
  category: string;
  is_recurring: boolean;
}

export interface OnboardingDraft {
  full_name: string;
  age_range: string;
  employment_status: string;
  occupation: string;
  monthly_income: number;
  primary_income_source: string;
  additional_income: number;
  pay_frequency: string;
  estimated_expenses: {
    housing: number;
    groceries: number;
    transportation: number;
    utilities: number;
    shopping: number;
    entertainment: number;
    subscriptions: number;
    healthcare: number;
    other: number;
  };
  current_savings: number;
  existing_debt: number;
  monthly_debt_repayment: number;
  other_commitments: number;
  financial_goals: string[];
  financial_challenges: string[];
  statement_transactions: ExtractedTransaction[];
}

const INITIAL_DRAFT: OnboardingDraft = {
  full_name: '',
  age_range: '',
  employment_status: '',
  occupation: '',
  monthly_income: 0,
  primary_income_source: 'Salary',
  additional_income: 0,
  pay_frequency: 'monthly',
  estimated_expenses: {
    housing: 0,
    groceries: 0,
    transportation: 0,
    utilities: 0,
    shopping: 0,
    entertainment: 0,
    subscriptions: 0,
    healthcare: 0,
    other: 0,
  },
  current_savings: 0,
  existing_debt: 0,
  monthly_debt_repayment: 0,
  other_commitments: 0,
  financial_goals: [],
  financial_challenges: [],
  statement_transactions: [],
};

interface OnboardingState {
  step: number;
  mode: 'voice' | 'manual';
  voiceMuted: boolean;
  draft: OnboardingDraft;
  setStep: (step: number) => void;
  setMode: (mode: 'voice' | 'manual') => void;
  toggleMute: () => void;
  patchDraft: (partial: Partial<OnboardingDraft>) => void;
  patchExpenses: (partial: Partial<OnboardingDraft['estimated_expenses']>) => void;
  setStatementTransactions: (txns: ExtractedTransaction[]) => void;
  mergeVoiceExtraction: (extracted: Record<string, any>) => void;
  syncToBackend: (complete?: boolean) => Promise<User>;
  resetDraft: () => void;
}

export const useOnboardingStore = create<OnboardingState>()(
  persist(
    (set, get) => ({
      step: 0,
      mode: 'voice',
      voiceMuted: false,
      draft: INITIAL_DRAFT,

      setStep: (step) => set({ step }),
      setMode: (mode) => set({ mode }),
      toggleMute: () => set((s) => ({ voiceMuted: !s.voiceMuted })),

      patchDraft: (partial) =>
        set((s) => ({ draft: { ...s.draft, ...partial } })),

      patchExpenses: (partial) =>
        set((s) => ({
          draft: {
            ...s.draft,
            estimated_expenses: { ...s.draft.estimated_expenses, ...partial },
          },
        })),

      setStatementTransactions: (txns) =>
        set((s) => ({ draft: { ...s.draft, statement_transactions: txns } })),

      mergeVoiceExtraction: (extracted) =>
        set((s) => {
          const next = { ...s.draft };
          const numericKeys = new Set([
            'monthly_income',
            'additional_income',
            'current_savings',
            'existing_debt',
            'monthly_debt_repayment',
            'other_commitments',
          ]);

          const parseNum = (v: unknown): number | null => {
            if (typeof v === 'number' && !Number.isNaN(v)) return v;
            if (typeof v === 'string' && v.trim()) {
              const digits = v.replace(/[^0-9.]/g, '');
              if (!digits) return null;
              const cleaned = Number(digits);
              return Number.isNaN(cleaned) ? null : cleaned;
            }
            return null;
          };

          for (const [key, val] of Object.entries(extracted || {})) {
            if (val === null || val === undefined || val === '') continue;
            if (key === 'estimated_expenses' && typeof val === 'object' && !Array.isArray(val)) {
              const exp = { ...next.estimated_expenses };
              for (const [ek, ev] of Object.entries(val)) {
                const n = parseNum(ev);
                if (n !== null && (n > 0 || !((exp as any)[ek] > 0))) {
                  (exp as any)[ek] = n;
                }
              }
              next.estimated_expenses = exp;
            } else if (Array.isArray(val) && val.length > 0) {
              (next as any)[key] = Array.from(new Set([...((next as any)[key] || []), ...val]));
            } else if (numericKeys.has(key)) {
              const n = parseNum(val);
              if (n !== null && (n > 0 || !((next as any)[key] > 0))) {
                (next as any)[key] = n;
              }
            } else {
              (next as any)[key] = val;
            }
          }
          return { draft: next };
        }),

      syncToBackend: async (complete = true) => {
        const { draft, step } = get();
        const res = await apiRequest<{ saved: boolean; user: User }>('/api/onboarding/save', {
          method: 'POST',
          body: JSON.stringify({
            ...draft,
            onboarding_step: step,
            complete,
          }),
        });
        return res.user;
      },

      resetDraft: () => set({ step: 0, draft: INITIAL_DRAFT }),
    }),
    {
      name: 'nemo_onboarding_draft_v1',
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);