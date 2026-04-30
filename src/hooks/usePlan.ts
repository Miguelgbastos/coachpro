import { useState, useEffect, useCallback } from "react";
import { fetchPlan, UserPlan } from "../services/plan-api";

const DEV_SKIP_PLAN_MOCK: UserPlan = {
  hasPlan: true,
  channelsLimit: 5,
  analysesPerMonth: 1000,
  analysesUsedThisMonth: 0,
  periodEnd: null,
};

export function usePlan(userId: string | undefined) {
  const [plan, setPlan] = useState<UserPlan | null>(null);
  const [loading, setLoading] = useState(true);

  const skipPlanCheck =
    import.meta.env.DEV && import.meta.env.VITE_DEV_SKIP_PLAN_CHECK === "true";

  const refresh = useCallback(async () => {
    if (!userId) {
      setPlan(null);
      setLoading(false);
      return;
    }
    if (skipPlanCheck) {
      setPlan(DEV_SKIP_PLAN_MOCK);
      setLoading(false);
      return;
    }
    setLoading(true);
    const data = await fetchPlan();
    setPlan(data);
    setLoading(false);
    if (!data && userId) {
      await new Promise((r) => setTimeout(r, 1000));
      const retryData = await fetchPlan();
      if (retryData) setPlan(retryData);
    }
  }, [userId, skipPlanCheck]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const canAnalyze = plan
    ? plan.hasPlan && plan.analysesUsedThisMonth < plan.analysesPerMonth
    : false;

  const canAddChannel = plan
    ? plan.hasPlan
    : false;

  return {
    plan,
    loading,
    refresh,
    canAnalyze,
    canAddChannel,
  };
}
