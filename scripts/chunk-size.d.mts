export const LIMIT: number;
export function sceneChunkNames(files: string[]): string[];
export function overBudget(sizes: Record<string, number>, limit: number): string[];
