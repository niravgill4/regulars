// What every screen has to pass: no accessibility violations, nothing wider than the screen, no small touch targets.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export const SIZES = [{ width: 320, height: 640 }, { width: 375, height: 740 }, { width: 1280, height: 800 }];
const shots = process.env.SHOTS;

type Check = (page: Page, name: string) => Promise<void>;
export const checkAt = (size: (typeof SIZES)[number]): Check => async (page, name) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.setViewportSize(size);
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const where = `${name} ${size.width} ${colorScheme}`;
    const wide = await page.evaluate(() => {
      const scope = document.querySelector('dialog[open]') ?? document.documentElement;
      return [scope, ...scope.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && getComputedStyle(e).overflowX === 'auto' || e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => e.outerHTML.slice(0, 120));
    });
    expect(wide, `${where}: too wide`).toEqual([]);
    const small = await page.evaluate(() => [...(document.querySelector('dialog[open]') ?? document).querySelectorAll('button, a, select, input:not([type=radio],[type=checkbox])')]
      .map((e) => ({ r: e.getBoundingClientRect(), html: e.outerHTML.slice(0, 100) })).filter(({ r }) => r.width && (r.height < 44 || r.width < 44)).map((x) => x.html));
    expect(small, `${where}: small target`).toEqual([]);
    const { violations } = await new AxeBuilder({ page: page as never }).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`), where).toEqual([]);
    if (shots) await page.screenshot({ path: `${shots}/${where.replaceAll(' ', '-')}.png`, fullPage: true });
  }
};
