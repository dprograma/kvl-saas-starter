"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, tokens } from "./api";
import type { AuthResponse, Organization, User } from "./types";

type AuthState = {
  user: User | null;
  orgs: Organization[];
  org: Organization | null;
  loading: boolean;
  setOrgId: (id: string) => void;
  signIn: (res: AuthResponse) => Promise<void>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);
const ORG_KEY = "kvl_org";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [orgId, setOrgIdState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!tokens.access) {
      setUser(null);
      setOrgs([]);
      setLoading(false);
      return;
    }
    try {
      const [me, list] = await Promise.all([api<User>("/auth/me/"), api<Organization[]>("/orgs/")]);
      setUser(me);
      setOrgs(list);
      const saved = localStorage.getItem(ORG_KEY);
      setOrgIdState(list.find((o) => o.id === saved)?.id ?? list[0]?.id ?? null);
    } catch {
      tokens.clear();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const value = useMemo<AuthState>(
    () => ({
      user,
      orgs,
      org: orgs.find((o) => o.id === orgId) ?? null,
      loading,
      setOrgId: (id) => {
        localStorage.setItem(ORG_KEY, id);
        setOrgIdState(id);
      },
      signIn: async (res) => {
        tokens.set(res.access, res.refresh);
        if (res.organization_id) localStorage.setItem(ORG_KEY, res.organization_id);
        await reload();
      },
      signOut: async () => {
        try {
          await api("/auth/logout/", { method: "POST", json: { refresh: tokens.refresh } });
        } catch {}
        tokens.clear();
        setUser(null);
        setOrgs([]);
      },
      reload,
    }),
    [user, orgs, orgId, loading, reload],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
