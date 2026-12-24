import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { getState, start, work } from './app';

const NAME = 'orivyn-sync';
TaskManager.defineTask(NAME, async () => {
  try {
    await start();
    await work();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch { return BackgroundTask.BackgroundTaskResult.Failed; }
});

/** The system decides the exact moment; 15 minutes is the shortest interval Android allows. */
export async function registerBackground(): Promise<void> {
  const wanted = !!getState().session || getState().settings.morning;
  const active = await TaskManager.isTaskRegisteredAsync(NAME);
  if (wanted && !active) await BackgroundTask.registerTaskAsync(NAME, { minimumInterval: 30 });
  if (!wanted && active) await BackgroundTask.unregisterTaskAsync(NAME);
}
