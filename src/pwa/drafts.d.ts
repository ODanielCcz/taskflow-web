export const sessionKey: string;
export const draftPrefix: string;
export interface OfflineItem {
  id: string;
  title: string;
}
export function boundOwner(): string | null;
export function boundAccount(owner: string | null): string | null;
export function belongsTo(owner: string, user: string): boolean;
export function bindDrafts(owner: string, user: string): void;
export function clearDrafts(owner: string): void;
export function listDrafts(owner: string): OfflineItem[];
export function enqueue(owner: string, input: string): string | null;
export function discard(owner: string, id: string): void;
