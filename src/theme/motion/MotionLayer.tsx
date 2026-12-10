import { memo } from "react";
import { useAiJobsContext } from "../../ai/AiJobsContext";
import type { AppTheme } from "../themes";
import { jobsBusy } from "./layer";
import { MotionCanvas } from "./MotionCanvas";

/**
 * The moving background, slowed while a conversion (`convertBusy`) or an AI job is running. Lives inside the AI jobs
 * provider; it only re-renders when the theme or one of the two busy flags changes, not on every progress update.
 */
export const MotionLayer = memo(function MotionLayer({ theme, convertBusy }: { theme: AppTheme; convertBusy: boolean }) {
  const { jobs } = useAiJobsContext();
  return <MotionCanvas theme={theme} busy={convertBusy || jobsBusy(jobs)} />;
});
