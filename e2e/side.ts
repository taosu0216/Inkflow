import type { Page } from '@playwright/test'

export const sidebar = (page: Page) => page.getByRole('complementary', { name: 'inkFlow', exact: true })
/** The row at the bottom of the list, named after whoever is signed in. */
export const members = /^空间成员，你是 /

/** Press something in the left list. Below 760px the list is a drawer that the top bar opens first. */
export async function side(page: Page, row: string | RegExp) {
  if ((page.viewportSize()?.width ?? 1440) < 760) await page.getByRole('button', { name: '展开 inkFlow 菜单', exact: true }).click()
  await sidebar(page).getByRole('button', { name: row, exact: true }).click()
}

/** The panel with the works of one project, where spaces and projects are added. */
export async function manageSpaces(page: Page) {
  await side(page, /^切换空间和项目/)
  await sidebar(page).getByRole('button', { name: '管理空间与项目…', exact: true }).click()
}
