import { useCallback, useEffect, useState } from "react";
import {
  fetchAccountContext,
} from "../services/account-members-api";
import {
  FULL_OWNER_PERMISSIONS,
  hasAccountPermission,
  type AccountContext,
  type AccountPermissionKey,
} from "../types/account-members";
import {
  clientCacheKey,
  readClientCache,
  writeClientCache,
} from "../utils/client-cache";

const ACCOUNT_CACHE_TTL_MS = 10 * 60 * 1000;

interface UseAccountMembershipReturn {
  account: AccountContext | null;
  loading: boolean;
  refresh: () => Promise<void>;
  workspaceUserId: string | undefined;
  permissions: AccountContext["permissions"] | undefined;
  can: (key: AccountPermissionKey) => boolean;
  isOwner: boolean;
  isMember: boolean;
}

export function useAccountMembership(
  authUserId: string | undefined,
): UseAccountMembershipReturn {
  const [account, setAccount] = useState<AccountContext | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!authUserId) {
      setAccount(null);
      setLoading(false);
      return;
    }

    const cacheKey = clientCacheKey("account", authUserId);
    const cachedAccount = readClientCache<AccountContext>(cacheKey, ACCOUNT_CACHE_TTL_MS);
    if (cachedAccount) {
      setAccount(cachedAccount);
      setLoading(false);
    } else {
      setLoading(true);
    }

    const data = await fetchAccountContext();
    if (data) {
      writeClientCache(cacheKey, data);
    }
    setAccount(data);
    setLoading(false);
  }, [authUserId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const permissions = account?.permissions;
  const workspaceUserId = account?.workspaceUserId ?? authUserId;

  const can = useCallback(
    (key: AccountPermissionKey) => {
      if (!permissions) {
        return !authUserId ? false : true;
      }
      return hasAccountPermission(permissions, key);
    },
    [permissions, authUserId],
  );

  return {
    account,
    loading,
    refresh,
    workspaceUserId,
    permissions: permissions ?? (authUserId ? FULL_OWNER_PERMISSIONS : undefined),
    can,
    isOwner: account?.isOwner ?? Boolean(authUserId),
    isMember: account?.isMember ?? false,
  };
}
