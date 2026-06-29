import { useState, useEffect, useCallback } from "react";
import { api } from "../api/client";

function cacheTheme(theme) {
  if (theme) localStorage.setItem("pj_theme", theme);
}

export function useAuth() {
  const [user, setUser]       = useState(null);
  const [loading, setLoading] = useState(true);

  const loadUser = useCallback(async () => {
    const token = localStorage.getItem("pj_token");
    if (!token) { setLoading(false); return; }
    try {
      const data = await api.me();
      cacheTheme(data.theme);
      setUser(data);
    } catch {
      localStorage.removeItem("pj_token");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadUser(); }, [loadUser]);

  const login = useCallback(async (username, password) => {
    const data = await api.login({ username, password });
    if (data.requires_2fa) return data;
    localStorage.setItem("pj_token", data.token);
    const me = await api.me();
    cacheTheme(me.theme);
    setUser(me);
    return null;
  }, []);

  const verify2fa = useCallback(async (pending_token, code) => {
    const data = await api.verify2fa(pending_token, code);
    localStorage.setItem("pj_token", data.token);
    const me = await api.me();
    cacheTheme(me.theme);
    setUser(me);
  }, []);

  const register = useCallback(async (fields) => {
    const data = await api.register(fields);
    localStorage.setItem("pj_token", data.token);
    const me = await api.me();
    cacheTheme(me.theme);
    setUser(me);
  }, []);

  const logout = useCallback(async () => {
    await api.logout().catch(() => {});
    localStorage.removeItem("pj_token");
    setUser(null);
  }, []);

  const updateTheme = useCallback(async (theme) => {
    await api.setTheme(theme);
    cacheTheme(theme);
    setUser((u) => ({ ...u, theme }));
  }, []);

  const updateUser = useCallback((patch) => {
    setUser((u) => ({ ...u, ...patch }));
  }, []);

  return { user, loading, login, verify2fa, register, logout, updateTheme, updateUser, reloadUser: loadUser };
}
