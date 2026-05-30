import React, { createContext, useContext, useEffect, useState } from "react";
import { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { Staff } from "../types/database";

interface AuthContextValue {
  session: Session | null;
  staff: Staff | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  session: null,
  staff: null,
  loading: true,
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [staff, setStaff] = useState<Staff | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      console.log("[auth] getSession:", data.session?.user?.id ?? "no session");
      setSession(data.session);
      if (data.session) fetchStaff(data.session.user.id);
      else setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, newSession) => {
        console.log("[auth] state change:", event, newSession?.user?.id ?? "no user");
        setSession(newSession);
        if (newSession) fetchStaff(newSession.user.id);
        else {
          setStaff(null);
          setLoading(false);
        }
      }
    );

    return () => listener.subscription.unsubscribe();
  }, []);

  async function fetchStaff(userId: string) {
    console.log("[auth] fetching staff for user:", userId);
    const { data, error } = await supabase
      .from("staff")
      .select("*")
      .eq("id", userId)
      .maybeSingle();
    if (error) console.error("[auth] staff fetch error:", error);
    console.log("[auth] staff data:", data);
    setStaff(data ?? null);
    setLoading(false);
  }

  async function signOut() {
    await supabase.auth.signOut();
  }

  return (
    <AuthContext.Provider value={{ session, staff, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
