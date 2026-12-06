import type { AddRequest, Duplicate } from '../../types';
import { api, errorText } from '../../lib/api';
import { toast } from '../../lib/store';

/**
 * Like the store's addChecked, but hands the whole duplicate record to the
 * question so it can tell "downloading", "finished" and "downloaded before" apart.
 */
export async function addCheckedFull(request: AddRequest, ask: (existing: Duplicate) => Promise<boolean>): Promise<string | null> {
  const existing = await api.findDuplicate(request).catch(() => null);
  if (existing && !(await ask(existing))) return null;
  try {
    return await api.add({ ...request, allowDuplicate: !!existing });
  } catch (e) {
    toast('error', errorText(e));
    return null;
  }
}
