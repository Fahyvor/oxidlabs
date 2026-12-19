import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import { toast } from "sleek-toast";
import api from "../api/api";

export interface UserProfile {
  id?: string;
  name: string;
  email: string;
  picture?: string;
  nairaBalance?: number;
}

interface AuthStorage {
  token: string;
  expiry: number;
}

interface JwtPayload {
  id?: string;
  email?: string;
  name?: string;
}

interface AuthContextType {
  token: string | null;
  user: UserProfile | null;
  isAuthenticated: boolean;
  loading: boolean;
  setToken: (token: string | null) => void;
  refreshProfile: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function parseJwt(token: string): JwtPayload | null {
  try {
    return JSON.parse(atob(token.split(".")[1])) as JwtPayload;
  } catch {
    return null;
  }
}

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [token, setTokenState] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [initialized, setInitialized] = useState(false);

  const refreshProfile = useCallback(async () => {
    try {
      const { data } = await api.get<{
        success: boolean;
        user: {
          id: string;
          email: string;
          name?: string;
          picture?: string;
          nairaBalance: number;
        };
      }>("/auth/me");
      if (data?.user) {
        setUser({
          id: data.user.id,
          email: data.user.email,
          name: data.user.name || "User",
          picture: data.user.picture,
          nairaBalance: Number(data.user.nairaBalance || 0),
        });
      }
    } catch {
      // Ignore silent profile refresh failure
    }
  }, []);

  useEffect(() => {
    const stored = sessionStorage.getItem("auth");

    if (stored) {
      try {
        const parsed: AuthStorage = JSON.parse(stored);

        if (Date.now() > parsed.expiry) {
          sessionStorage.removeItem("auth");
        } else {
          setTokenState(parsed.token);
          const payload = parseJwt(parsed.token);
          if (payload) {
            setUser({
              id: payload.id,
              email: payload.email ?? "",
              name: payload.name || "User",
            });
          }
        }
      } catch {
        sessionStorage.removeItem("auth");
      }
    }

    setInitialized(true);
  }, []);

  const setToken = (newToken: string | null) => {
    if (newToken) {
      const expiry = Date.now() + 7 * 24 * 60 * 60 * 1000;
      const data: AuthStorage = { token: newToken, expiry };
      sessionStorage.setItem("auth", JSON.stringify(data));
      setTokenState(newToken);

      const payload = parseJwt(newToken);
      if (payload) {
        setUser({
          id: payload.id,
          email: payload.email ?? "",
          name: payload.name || "User",
        });
      }

      toast.success("Login successful");
    } else {
      sessionStorage.removeItem("auth");
      setTokenState(null);
      setUser(null);
    }
  };

  const logout = useCallback(() => {
    sessionStorage.removeItem("auth");
    setTokenState(null);
    setUser(null);
    toast.success("Signed out");
  }, []);

  useEffect(() => {
    if (!token) return;
    void refreshProfile();

    const stored = sessionStorage.getItem("auth");
    if (!stored) return;

    const parsed: AuthStorage = JSON.parse(stored);
    const timeout = parsed.expiry - Date.now();

    if (timeout <= 0) {
      logout();
      return;
    }

    const timer = setTimeout(() => {
      logout();
    }, timeout);

    return () => clearTimeout(timer);
  }, [token, logout, refreshProfile]);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        isAuthenticated: !!token,
        loading: !initialized,
        setToken,
        refreshProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("AuthContext missing provider");
  return ctx;
};
