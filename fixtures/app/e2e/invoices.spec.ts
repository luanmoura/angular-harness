import { expect, test } from '@playwright/test';

test('o filtro sobrevive a recarregar a página e ao botão voltar', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('rowheader')).toHaveCount(3);

  await page.getByRole('combobox', { name: 'Status' }).selectOption('paid');
  await expect(page).toHaveURL(/status=paid/);
  await expect(page.getByRole('rowheader')).toHaveText(['Livraria Lua']);

  await page.reload();
  await expect(page.getByRole('rowheader')).toHaveText(['Livraria Lua']);
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveValue('paid');

  await page.goBack();
  await expect(page.getByRole('rowheader')).toHaveCount(3);
});
