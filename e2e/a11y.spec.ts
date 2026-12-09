import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// A floor, not a ceiling: axe-core finds only part of the WCAG problems. Add every screen of the app to ROUTES
// and also check the interactive states (open modal, form error) in tests of their own.
// disableRules/exclude require an "a11y-waiver" comment with the issue number.
const ROUTES = ['/'];
const WCAG_AA_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

for (const route of ROUTES) {
  test.describe(`Accessibility (WCAG 2.2 AA) on ${route}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(route);
      await expect(page.locator('h1')).toBeVisible();
    });

    test('no violations axe can detect', async ({ page }) => {
      const results = await new AxeBuilder({ page }).withTags(WCAG_AA_TAGS).analyze();
      expect(results.violations).toEqual([]);
    });

    test('Tab reaches a control and the focus is visible', async ({ page }) => {
      await page.keyboard.press('Tab');

      const focus = await page.evaluate(() => {
        const element = document.activeElement;
        if (!element || element === document.body) return null;
        const style = getComputedStyle(element);
        const outline = style.outlineStyle === 'none' ? 0 : parseFloat(style.outlineWidth);
        return { tag: element.tagName, visible: outline >= 2 || style.boxShadow !== 'none' };
      });

      expect(focus).toMatchObject({ visible: true });
    });
  });
}
