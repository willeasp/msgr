import type { Page } from '@playwright/test';

/** The main thread's time and the page's memory, from Chromium itself. */
export async function metrics(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const read = async () => {
    const { metrics } = (await cdp.send('Performance.getMetrics')) as {
      metrics: { name: string; value: number }[];
    };
    return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
  };
  return {
    /** Milliseconds of script, layout and style, and the rest, while `action` runs. */
    async during(action: () => Promise<unknown>) {
      const before = await read();
      await action();
      const after = await read();
      const ms = (name: string) =>
        Math.round(((after[name] ?? 0) - (before[name] ?? 0)) * 1000 * 10) / 10;
      return {
        task: ms('TaskDuration'),
        script: ms('ScriptDuration'),
        layout: ms('LayoutDuration'),
        style: ms('RecalcStyleDuration'),
        layouts: (after['LayoutCount'] ?? 0) - (before['LayoutCount'] ?? 0),
      };
    },
    async heap() {
      await cdp.send('HeapProfiler.collectGarbage');
      const now = await read();
      return {
        heapMB: Math.round(((now['JSHeapUsedSize'] ?? 0) / 2 ** 20) * 10) / 10,
        nodes: now['Nodes'] ?? 0,
      };
    },
  };
}
