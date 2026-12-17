import { expect, test } from '@playwright/test'

async function expectNoHorizontalScroll(page) {
  await expect.poll(() => page.evaluate(() => {
    const panels = document.querySelectorAll('main, [role="dialog"], .modal-body, .drawer-body')
    return [document.documentElement, ...panels].every(panel => panel.scrollWidth <= panel.clientWidth + 1)
  })).toBe(true)
}

test('Chi tiêu giữ ngân sách và khoản chi sau khi sửa, tải lại và xóa', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('nhip-viec-initialized')) return
    localStorage.setItem('nhip-viec-initialized', 'true')
    localStorage.setItem('nhip-viec-settings', JSON.stringify({ onboardingSeen: true }))
  })
  await page.goto('/chi-tieu')
  const dialog = page.getByRole('dialog')
  const button = name => page.getByRole('button', { name, exact: true })
  const save = dialog.getByRole('button', { name: 'Lưu', exact: true })
  const title = dialog.getByLabel('Tên khoản chi')
  const amount = dialog.getByLabel('Số tiền (₫)')
  const budget = dialog.getByLabel('Ngân sách tháng (₫)')
  const category = dialog.getByLabel('Danh mục')
  const date = dialog.getByLabel('Ngày chi')
  const original = 'Bữa trưa khi đi công tác'
  const edited = 'Bữa trưa khi đi công tác cùng nhóm dự án'

  await button('Thêm khoản chi').first().click()
  await title.fill(original)
  await amount.fill('75000')
  await category.selectOption({ index: 1 })
  const selectedCategory = await category.inputValue()
  const selectedDate = await date.inputValue()
  expect(selectedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  await expectNoHorizontalScroll(page)
  await save.click()
  await expect(button(`Sửa ${original}`)).toBeVisible()

  await button('Ngân sách').click()
  await budget.fill('3000000')
  await save.click()
  await button(`Sửa ${original}`).click()
  await title.fill(edited)
  await amount.fill('95000')
  await save.click()
  await expect(button(`Sửa ${edited}`)).toBeVisible()
  await page.reload()
  await expect(button(`Sửa ${edited}`)).toBeVisible()
  await expectNoHorizontalScroll(page)

  await button('Ngân sách').click()
  await expect(budget).toHaveValue(/^(3000000|3\.000\.000)$/)
  await save.click()
  await button(`Sửa ${edited}`).click()
  await expect(title).toHaveValue(edited)
  await expect(amount).toHaveValue(/^(95000|95\.000)$/)
  await expect(category).toHaveValue(selectedCategory)
  await expect(date).toHaveValue(selectedDate)
  await save.click()
  await button(`Xóa ${edited}`).click()
  await dialog.getByRole('button', { name: 'Xóa', exact: true }).click()
  await expect(button(`Sửa ${edited}`)).toHaveCount(0)
  await page.reload()
  await expect(button('Thêm khoản chi').first()).toBeVisible()
  await expect(button(`Sửa ${edited}`)).toHaveCount(0)
  await expectNoHorizontalScroll(page)
})
