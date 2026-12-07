import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Piso, não teto: axe-core encontra só parte dos problemas de WCAG. Inclua em ROUTES cada tela do app
// e analise também os estados interativos (modal aberto, erro de formulário) em testes próprios.
// disableRules/exclude exigem comentário "a11y-waiver" com o número da issue.
const ROUTES = ['/'];
const WCAG_AA_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

for (const route of ROUTES) {
  test.describe(`Acessibilidade (WCAG 2.2 AA) em ${route}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(route);
      await expect(page.locator('h1')).toBeVisible();
    });

    test('sem violações detectáveis pelo axe', async ({ page }) => {
      const results = await new AxeBuilder({ page }).withTags(WCAG_AA_TAGS).analyze();
      expect(results.violations).toEqual([]);
    });

    test('Tab alcança um controle e o foco é visível', async ({ page }) => {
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
