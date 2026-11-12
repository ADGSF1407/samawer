import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode
} from "react";

import { clearAccount, syncOutbox } from "./offline";
import * as auth from "./session";
import * as api from "./api";

interface SessionContextValue {
  session: auth.Session | null;
  account: auth.AccountMeta | null;
  register: (phone: string, pin: string) => Promise<string>;
  login: (phone: string, pin: string) => Promise<void>;
  unlock: (pin: string) => Promise<void>;
  recover: (phone: string, code: string, newPin: string) => Promise<string>;
  changePin: (oldPin: string, newPin: string) => Promise<void>;
  rotate: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  logout: () => void;
  forget: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<auth.Session | null>(null);
  const [account, setAccount] = useState<auth.AccountMeta | null>(() => auth.loadAccount());

  const register = useCallback(async (phone: string, pin: string) => {
    const result = await auth.register(phone, pin);
    setSession(result.session);
    setAccount(result.session.account);
    return result.recoveryCode;
  }, []);

  const login = useCallback(async (phone: string, pin: string) => {
    const next = await auth.login(phone, pin);
    setSession(next);
    setAccount(next.account);
  }, []);

  const unlock = useCallback(
    async (pin: string) => {
      if (!account) throw new Error("Aucun compte local.");
      const next = await auth.unlock(pin, account);
      setSession(next);
    },
    [account]
  );

  const recover = useCallback(async (phone: string, code: string, newPin: string) => {
    const result = await auth.recoverAccount(phone, code, newPin);
    setSession(result.session);
    setAccount(result.session.account);
    return result.recoveryCode;
  }, []);

  const changePin = useCallback(
    async (oldPin: string, newPin: string) => {
      if (!session) throw new Error("Aucune session active.");
      const next = await auth.changePin(session, oldPin, newPin);
      setSession(next);
      setAccount(next.account);
    },
    [session]
  );

  const rotate = useCallback(async () => {
    if (!session) throw new Error("Aucune session active.");
    const synced = await syncOutbox(session);
    if (synced.pending > 0) {
      throw new Error(
        "Des modifications hors ligne attendent. Synchronisez avant de changer la clé."
      );
    }
    const next = await auth.rotateRecords(session);
    setSession(next);
    setAccount(next.account);
    await clearAccount(next.account.phone);
  }, [session]);

  const logout = useCallback(() => setSession(null), []);

  const forget = useCallback(async () => {
    if (account) await clearAccount(account.phone);
    auth.forgetAccount();
    setAccount(null);
    setSession(null);
  }, [account]);

  const deleteAccount = useCallback(async () => {
    if (!session) throw new Error("Aucune session active.");
    await api.deleteAccount(session);
    if (account) await clearAccount(account.phone);
    auth.forgetAccount();
    setAccount(null);
    setSession(null);
  }, [session, account]);

  const value = useMemo<SessionContextValue>(
    () => ({
      session,
      account,
      register,
      login,
      unlock,
      recover,
      changePin,
      rotate,
      deleteAccount,
      logout,
      forget
    }),
    [session, account, register, login, unlock, recover, changePin, rotate, deleteAccount, logout, forget]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used within SessionProvider");
  return value;
}
