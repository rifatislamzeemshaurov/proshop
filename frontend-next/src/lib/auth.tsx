"use client";
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { asJson } from "./api";

/**
 * Sign-in state.
 *
 * The access token lives only in this module's memory and lasts 15 minutes. What
 * keeps someone signed in is an HttpOnly cookie that no script can read, so
 * there is nothing in the browser's storage for an attacker to steal.
 */
export type User = { id: number; _id: number; username: string; email: string; name: string; isAdmin: boolean };
type Session = User & { token: string };

type Ctx = {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<string>;
  updateProfile: (name: string, email: string, password: string, currentPassword: string) => Promise<string | null>;
  logout: () => Promise<void>;
  authFetch: (path: string, init?: RequestInit) => Promise<Response>;
};

const AuthCtx = createContext<Ctx | null>(null);
const FLAG = "signed-in"; // only says "worth asking the server"; carries no data

let token = "";
let expires = 0;
let refreshing: Promise<User | null> | null = null;

export const post = (path: string, body: object = {}, method = "POST", auth = "") =>
  fetch(path, {
    method,
    headers: { "Content-Type": "application/json", ...(auth && { Authorization: `Bearer ${auth}` }) },
    body: JSON.stringify(body),
  });

function remember({ token: t, ...user }: Session): User {
  token = t;
  expires = JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp * 1000;
  try { localStorage.setItem(FLAG, "1"); } catch {}
  return user;
}

function forget() {
  token = "";
  expires = 0;
  try { localStorage.removeItem(FLAG); } catch {}
}

/** Trade the cookie for a new access token. Several callers at once share one request. */
function refresh() {
  return (refreshing ??= (async () => {
    try {
      const res = await post("/api/users/token/refresh/");
      if (res.status === 401) {
        forget();
        return null;
      }
      return remember(await asJson<Session>(res));
    } finally {
      refreshing = null;
    }
  })());
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let flagged = false;
    try {
      localStorage.removeItem("userInfo"); // older versions kept a 30-day token here
      flagged = !!localStorage.getItem(FLAG);
    } catch {}
    const restore = flagged ? refresh().then(setUser, () => {}) : Promise.resolve();
    void restore.then(() => setReady(true));

    // Signing out (or in) in one tab does the same in the others.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== FLAG) return;
      if (e.newValue) void refresh().then(setUser, () => {});
      else {
        token = "";
        expires = 0;
        setUser(null);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    setUser(remember(await asJson<Session>(await post("/api/users/login/", { username: email, password }))));
  }, []);

  const register = useCallback(
    async (name: string, email: string, password: string) =>
      (await asJson<{ detail: string }>(await post("/api/users/register/", { name, email, password }))).detail,
    [],
  );

  const logout = useCallback(async () => {
    forget();
    setUser(null);
    await post("/api/users/logout/").catch(() => {});
  }, []);

  const authFetch = useCallback(async (path: string, init: RequestInit = {}) => {
    const send = () => fetch(path, { ...init, headers: { ...init.headers, ...(token && { Authorization: `Bearer ${token}` }) } });
    if (Date.now() > expires - 20_000) setUser(await refresh());
    let res = await send();
    if (res.status === 401 && token) {
      // Rejected early: the password changed or the account was disabled elsewhere.
      setUser(await refresh());
      if (token) res = await send();
    }
    return res;
  }, []);

  const updateProfile = useCallback(
    async (name: string, email: string, password: string, currentPassword: string) => {
      const res = await authFetch("/api/users/profile/update/", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password, currentPassword }),
      });
      const { pendingEmail, ...session } = await asJson<Session & { pendingEmail: string | null }>(res);
      setUser(remember(session));
      return pendingEmail;
    },
    [authFetch],
  );

  const value = useMemo(
    () => ({ user, ready, login, register, updateProfile, logout, authFetch }),
    [user, ready, login, register, updateProfile, logout, authFetch],
  );
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("useAuth outside provider");
  return c;
};

/** Where to go after signing in. Only paths on this site: "//evil.example" is not one. */
export const safeNext = () => {
  const next = new URLSearchParams(window.location.search).get("next") ?? "";
  return /^\/(?![/\\])/.test(next) ? next : "";
};
