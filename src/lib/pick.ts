// The Windows "open" and "save as" windows. A test run (savetest.ts) queues its answers here instead of a person.
import { open as winOpen, save as winSave } from '@tauri-apps/plugin-dialog';

export const scripted: { answers: (string | string[] | null)[] | null; asked: string[] } = { answers: null, asked: [] };

export const open: typeof winOpen = ((o: any) => {
  if (!scripted.answers) return winOpen(o);
  return Promise.resolve(scripted.answers.shift() ?? null);
}) as any;

export const save: typeof winSave = (o) => {
  if (!scripted.answers) return winSave(o);
  scripted.asked.push(o?.defaultPath ?? '');
  const a = scripted.answers.shift() ?? null;
  return Promise.resolve(a as string | null);
};
