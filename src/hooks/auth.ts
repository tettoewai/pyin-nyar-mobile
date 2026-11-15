import { ApiError } from "@/lib/api";
import { authApi, User } from "@/lib/auth-api";
import { getTokens } from "@/lib/session";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

export const SESSION_KEY = ["session"] as const;

/**
 * A 401 means the refresh token is gone. Drop the cached session so the root
 * navigator falls back to the login screen instead of stranding the user.
 */
function handleAuthError(error: unknown) {
  if (error instanceof ApiError && error.status === 401) {
    queryClient.setQueryData(SESSION_KEY, null);
  }
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: handleAuthError }),
  mutationCache: new MutationCache({ onError: handleAuthError }),
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000,
      // Retrying a 401 cannot succeed: the access token was already refreshed.
      retry: (failureCount, error) =>
        !(error instanceof ApiError && error.status === 401) &&
        failureCount < 1,
    },
  },
});

export function useSession() {
  return useQuery<User | null>({
    queryKey: SESSION_KEY,
    queryFn: async () => {
      const { refresh } = await getTokens();
      if (!refresh) return null;
      try {
        return await authApi.me();
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    retry: false,
  });
}

function useAuthMutation<TArgs extends unknown[], T = User>(
  fn: (...a: TArgs) => Promise<T>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: TArgs) => fn(...args),
    onSuccess: (user) => qc.setQueryData(SESSION_KEY, user),
  });
}

export const useLogin = () =>
  useAuthMutation<[string, string]>((email, password) =>
    authApi.login(email, password),
  );
export const useSignup = () =>
  useAuthMutation<
    [
      {
        email: string;
        password: string;
        userName: string;
        confirmPassword: string;
        otp: string;
      },
    ]
  >((b) => authApi.signup(b));
export const useGoogleLogin = () => useAuthMutation<[]>(() => authApi.google());
export const useRequestOtp = () =>
  useMutation({
    mutationFn: (v: { email: string; purpose: "signup" | "reset-password" }) =>
      authApi.requestOtp(v.email, v.purpose),
  });
export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => authApi.logout((await getTokens()).refresh),
    onSettled: () => {
      qc.setQueryData(SESSION_KEY, null);
      qc.removeQueries({ queryKey: SESSION_KEY });
    },
  });
}
