"use client";

import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Toaster } from "sonner";

import { useSession } from "@/lib/auth-client";
import { CATERPRO_EVENTS_CHANNEL, type CaterProEventMessage } from "@/lib/caterpro-events";
import { initPostHog, posthog } from "@/lib/posthog";
import { queryKeys } from "@/lib/query-keys";

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000,
        gcTime: 5 * 60 * 1000,
        retry: 1,
        refetchOnWindowFocus: true,
        refetchOnMount: true
      },
      mutations: {
        retry: 0
      }
    }
  });
}

function QueryRealtimeSync() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const channel = new BroadcastChannel(CATERPRO_EVENTS_CHANNEL);

    channel.onmessage = (event: MessageEvent<CaterProEventMessage>) => {
      if (event.data?.type !== "NEW_LEAD") return;

      void queryClient.invalidateQueries({ queryKey: queryKeys.leads.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.stats() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });

      toast.info("New lead received!", {
        description: "A new inquiry has come in",
        duration: 4000
      });
    };

    return () => channel.close();
  }, [queryClient]);

  useEffect(() => {
    function handleVisibilityChange() {
      if (document.visibilityState !== "visible") return;

      void queryClient.invalidateQueries({
        queryKey: queryKeys.dashboard.stats(),
        refetchType: "active"
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.leads.all,
        refetchType: "active"
      });
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [queryClient]);

  return null;
}

/**
 * The QueryClient lives for the whole SPA lifetime. Sign-out/sign-in use client-side
 * navigation, so without this guard the previous user's cached role (`team.me`) and
 * dashboard data would be served to the next user until a hard refresh.
 * Clears the entire cache whenever the authenticated user id changes.
 */
function SessionCacheGuard() {
  const queryClient = useQueryClient();
  const { data, isPending } = useSession();
  const userId = data?.user?.id ?? null;
  const lastUserId = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (isPending) return;
    if (lastUserId.current !== undefined && lastUserId.current !== userId) {
      queryClient.clear();
    }
    lastUserId.current = userId;
  }, [isPending, userId, queryClient]);

  return null;
}

function PostHogPageViews() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    posthog.capture("$pageview");
  }, [pathname, searchParams]);

  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(makeQueryClient);

  useEffect(() => {
    initPostHog();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <SessionCacheGuard />
      <QueryRealtimeSync />
      <Suspense fallback={null}>
        <PostHogPageViews />
      </Suspense>
      {children}
      <Toaster position="bottom-right" richColors />
      {process.env.NODE_ENV === "development" ? (
        <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-left" />
      ) : null}
    </QueryClientProvider>
  );
}
