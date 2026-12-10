import { createContext, useContext, type ReactNode } from "react";
import { useAiJobs } from "./useAiJobs";

type Value = ReturnType<typeof useAiJobs>;
const Ctx = createContext<Value | null>(null);

/**
 * Keeps the AI jobs above the mode switch (they survive changing mode) without making the page re-render on every
 * progress event: the provider re-renders from its own state, but its `children` are the same elements, so only the
 * components that read the context update.
 */
export function AiJobsProvider({ children }: { children: ReactNode }) {
  return <Ctx.Provider value={useAiJobs()}>{children}</Ctx.Provider>;
}

export function useAiJobsContext(): Value {
  const v = useContext(Ctx);
  if (!v) throw new Error("AiJobsProvider is missing");
  return v;
}
