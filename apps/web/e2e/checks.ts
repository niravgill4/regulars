// What every screen has to pass: no accessibility violations, nothing wider than the screen, no targets too small for a finger or a mouse.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export const SIZES = [{ width: 320, height: 640 }, { width: 375, height: 740 }, { width: 1280, height: 800 }];
const shots = process.env.SHOTS;

type Check = (page: Page, name: string) => Promise<void>;
export const checkAt = (size: (typeof SIZES)[number]): Check => async (page, name) => {
  await page.setViewportSize(size);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const where = `${name} ${size.width}`, least = size.width < 820 ? 44 : 24;
  const wide = await page.evaluate(() => {
    const scope = document.querySelector('dialog[open]') ?? document.documentElement;
    return [scope, ...scope.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && getComputedStyle(e).overflowX === 'auto' || e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => e.outerHTML.slice(0, 120));
  });
  expect(wide, `${where}: too wide`).toEqual([]);
  const small = await page.evaluate((least) => [...(document.querySelector('dialog[open]') ?? document).querySelectorAll('button, a, select, input:not([type=radio],[type=checkbox])')]
    // Links inside a line of text are as tall as the text. A label on the map shrinks to a dot when it would cover another, and the list has the same button.
    .filter((e) => !e.matches('p a, .pin[data-small]'))
    .map((e) => ({ r: e.getBoundingClientRect(), html: e.outerHTML.slice(0, 100) })).filter(({ r }) => r.width && (r.height < least || r.width < least)).map((x) => x.html), least);
  expect(small, `${where}: small target`).toEqual([]);
  const { violations } = await new AxeBuilder({ page: page as never }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`), where).toEqual([]);
  if (shots) await page.screenshot({ path: `${shots}/${where.replaceAll(' ', '-')}.png`, fullPage: true });
};
