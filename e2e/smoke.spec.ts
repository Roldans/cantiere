import { expect, test } from '@playwright/test'

test('the app loads in local-only mode', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await page.goto('/')

  await expect(page).toHaveTitle('Cantiere')
  // A fresh browser has no saved projects, so the first visit is in English.
  await expect(page.getByText('Local-only mode: Google sign-in is not configured')).toBeVisible()
  await expect(page.locator('#root')).not.toBeEmpty()
  expect(errors).toEqual([])
})
