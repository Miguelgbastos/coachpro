import { useState, useEffect, useCallback } from "react";
import { fetchPlan, UserPlan } from "../services/plan-api";
import {
  clientCacheKey,
  readClientCache,
  writeClientCache,
} from "../utils/client-cache";

const PLAN_CACHE_TTL_MS = 5 * 60 * 1000;

const DEV_SKIP_PLAN_MOCK: UserPlan = {
  hasPlan: true,
  channelsLimit: 999,
  analysesPerMonth: 1000,
  analysesUsedThisMonth: 0,
  currentUsages: 1000,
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

    const cacheKey = clientCacheKey("plan", userId);
    const cachedPlan = readClientCache<UserPlan>(cacheKey, PLAN_CACHE_TTL_MS);
    if (cachedPlan) {
      setPlan(cachedPlan);
      setLoading(false);
    } else {
      setLoading(true);
    }

    const data = await fetchPlan();
    if (data) {
      writeClientCache(cacheKey, data);
      setPlan(data);
    } else if (!cachedPlan) {
      await new Promise((r) => setTimeout(r, 1000));
      const retryData = await fetchPlan();
      if (retryData) {
        writeClientCache(cacheKey, retryData);
        setPlan(retryData);
      }
    }
    setLoading(false);
  }, [userId, skipPlanCheck]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const canAnalyze = plan
    ? plan.hasPlan && plan.currentUsages > 0
    : false;

  const canAddChannel = plan?.hasPlan ?? false;

  return {
    plan,
    loading,
    refresh,
    canAnalyze,
    canAddChannel,
  };
}
