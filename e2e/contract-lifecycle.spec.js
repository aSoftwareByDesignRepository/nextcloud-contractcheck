// @ts-check
import { test, expect } from '@playwright/test'
import { login, credsFromEnv } from './helpers/auth.js'
import { apiCall, apiPost, uniqueTitle, archiveContract } from './helpers/api.js'

const admin = credsFromEnv('ADMIN')
const viewer = credsFromEnv('E2E')

test.describe('contract lifecycle', () => {
	test.skip(!admin, 'Requires NC_ADMIN_* credentials')

	test('create → activate → deadline chip → edit → CAS conflict', async ({ page }) => {
		await login(page, admin)
		const title = uniqueTitle()

		// --- Create via the real form ---
		await page.goto('/apps/contractcheck/contracts/new', { waitUntil: 'domcontentloaded' })
		await expect(page.locator('#cc-contract-form')).toBeVisible()
		await page.fill('#cc-f-title', title)
		await page.fill('#cc-f-start', '2026-01-01')
		await page.fill('#cc-f-end', '2028-12-31')
		await page.selectOption('#cc-f-notice-unit', 'months')
		await page.fill('#cc-f-notice-value', '3')
		await page.click('#cc-form-save')

		// Redirected to the detail page.
		await page.waitForURL(/\/contracts\/\d+/, { timeout: 20_000 })
		const detailUrl = page.url()
		await expect(page.locator('#cc-detail-loading')).toBeHidden({ timeout: 15_000 })
		await expect(page.locator('#cc-hero-title')).toHaveText(title)

		// --- Activate (draft → active transition) ---
		await page.getByRole('button', { name: 'Activate' }).click()
		await expect(page.locator('#cc-hero-badges')).toContainText(/active/i, { timeout: 15_000 })
		// Deadline hero renders the computed cancel-by.
		await expect(page.locator('#cc-hero-deadline')).not.toBeEmpty()

		// --- Edit round-trip (CAS succeeds on fresh revision) ---
		await page.locator('#cc-detail-actions a[href$="/edit"]').click()
		await page.waitForURL(/\/edit$/, { timeout: 15_000 })
		await expect(page.locator('#cc-f-title')).toHaveValue(title, { timeout: 15_000 })
		await page.fill('#cc-f-title', `${title} v2`)
		await page.click('#cc-form-save')
		await page.waitForURL(/\/contracts\/\d+$/, { timeout: 20_000 })
		await expect(page.locator('#cc-hero-title')).toHaveText(`${title} v2`)

		// --- CAS conflict: stale revision must not silently overwrite ---
		const id = detailUrl.match(/\/contracts\/(\d+)/)?.[1]
		const stale = await apiCall(page, 'PUT', `/api/contracts/${id}`, {
			revision: 0, title: 'stale write',
		})
		expect(stale.status).toBe(409)
		expect(stale.json?.success).toBe(false)

		// --- Terminate via shared confirm dialog: open → Escape keeps state → confirm ---
		// Structural selector: the only danger-class action on an active contract.
		await page.locator('#cc-detail-actions button.cc-btn--danger').click()
		const dlg = page.locator('dialog.cc-dialog.confirm-dialog[open]')
		await expect(dlg).toBeVisible()
		await page.keyboard.press('Escape')
		await expect(dlg).toBeHidden()
		await expect(page.locator('#cc-hero-badges')).toContainText(/active/i)
		// Re-open and confirm this time.
		await page.locator('#cc-detail-actions button.cc-btn--danger').click()
		await expect(dlg).toBeVisible()
		await dlg.locator('.cc-btn--danger').click()
		await expect(dlg).toBeHidden()
		await expect(page.locator('#cc-hero-badges')).toContainText(/terminated/i, { timeout: 15_000 })

		await archiveContract(page, id)
	})

	test('uniform 404 for out-of-scope and missing contracts', async ({ page }) => {
		await login(page, admin)
		await page.goto('/apps/contractcheck/', { waitUntil: 'domcontentloaded' })
		const missing = await apiCall(page, 'GET', '/api/contracts/999999')
		expect(missing.status).toBe(404)
		expect(missing.json).toMatchObject({ success: false, error: 'NOT_FOUND' })
	})

	test('cost visibility: manager sees cost panel, viewer does not', async ({ page, browser }) => {
		test.skip(!viewer, 'Requires NC_E2E_* credentials')
		await login(page, admin)
		const title = uniqueTitle('CostGate')
		// Seed an active contract with a cost entry via API.
		await page.goto('/apps/contractcheck/', { waitUntil: 'domcontentloaded' })
		const c = await apiPost(page, '/api/contracts', {
			title, type: 'rent', scope: 'org', status: 'draft',
			startDate: '2026-01-01', endDate: '2028-12-31',
			termKind: 'fixed', noticeValue: 3, noticeUnit: 'months',
			noticeAnchor: 'contract_end', leadDays: [30],
		})
		const cost = await apiPost(page, `/api/contracts/${c.id}/costs`, {
			label: 'Monthly rent', amountCents: 120000, currency: 'EUR',
			interval: 'monthly', validFrom: '2026-01-01',
		})

		// Manager sees the cost panel + rollup.
		await page.goto(`/apps/contractcheck/contracts/${c.id}`, { waitUntil: 'domcontentloaded' })
		await expect(page.locator('#cc-detail-loading')).toBeHidden({ timeout: 15_000 })
		await expect(page.locator('#cc-d-costs-panel')).toBeVisible()
		await expect(page.locator('#cc-d-costs-body')).toContainText('Monthly rent')

		// Viewer sees the contract but NO cost data anywhere in the payload/DOM.
		const ctx2 = await browser.newContext()
		const page2 = await ctx2.newPage()
		await login(page2, viewer)
		await page2.goto(`/apps/contractcheck/contracts/${c.id}`, { waitUntil: 'domcontentloaded' })
		await expect(page2.locator('#cc-detail-loading')).toBeHidden({ timeout: 15_000 })
		await expect(page2.locator('#cc-hero-title')).toHaveText(title)
		await expect(page2.locator('#cc-d-costs-panel')).toBeHidden()
		await expect(page2.locator('#cc-d-costs-body')).toBeEmpty()
		// And the API itself refuses to leak.
		const costs = await apiCall(page2, 'GET', `/api/contracts/${c.id}/costs`)
		expect([403, 404]).toContain(costs.status)
		await ctx2.close()

		await apiCall(page, 'DELETE', `/api/contracts/${c.id}/costs/${cost.id}`)
		await archiveContract(page, c.id)
	})

	test('negative cost entry via UI form nets against the bound total', async ({ page }) => {
		await login(page, admin)
		const title = uniqueTitle('Credit')
		await page.goto('/apps/contractcheck/', { waitUntil: 'domcontentloaded' })
		const c = await apiPost(page, '/api/contracts', {
			title, type: 'rent', scope: 'org', status: 'draft',
			startDate: '2026-01-01', endDate: '2028-12-31',
			termKind: 'fixed', noticeValue: 3, noticeUnit: 'months',
			noticeAnchor: 'contract_end', leadDays: [30],
		})
		// 1 200.00 €/month bound → 14 400.00 € annualized.
		await apiPost(page, `/api/contracts/${c.id}/costs`, {
			label: 'Monthly rent', amountCents: 120000, currency: 'EUR',
			interval: 'monthly', validFrom: '2026-01-01',
		})

		await page.goto(`/apps/contractcheck/contracts/${c.id}`, { waitUntil: 'domcontentloaded' })
		await expect(page.locator('#cc-detail-loading')).toBeHidden({ timeout: 15_000 })
		await expect(page.locator('#cc-cost-form')).toBeVisible()

		// A −10.00 €/month credit through the real form (parseAmount → API →
		// render): label, minus amount in the table, and a netted rollup.
		const form = page.locator('#cc-cost-form')
		await form.locator('input[name="label"]').fill('Erstattung')
		await form.locator('input[name="amount"]').fill('-10,00')
		await form.locator('select[name="interval"]').selectOption('monthly')
		await form.locator('button[type="submit"]').click()

		const row = page.locator('#cc-d-costs-body tr', { hasText: 'Erstattung' })
		await expect(row).toContainText(/[−-].{0,4}10[.,]00/, { timeout: 15_000 })
		// 14 400.00 − 120.00 = 14 280.00 annualized — the credit is netted,
		// not dropped or absolutized.
		await expect(page.locator('#cc-d-rollup')).toContainText(/14[.,\s]?280/)

		await archiveContract(page, c.id)
	})

	test('document picker: manager gets the wired control, viewer gets neither control nor wiring', async ({ page, browser }) => {
		test.skip(!viewer, 'Requires NC_E2E_* credentials')
		await login(page, admin)
		const title = uniqueTitle('DocGate')
		await page.goto('/apps/contractcheck/', { waitUntil: 'domcontentloaded' })
		const c = await apiPost(page, '/api/contracts', {
			title, type: 'rent', scope: 'org', status: 'draft',
			startDate: '2026-01-01', endDate: '2028-12-31',
			termKind: 'fixed', noticeValue: 3, noticeUnit: 'months',
			noticeAnchor: 'contract_end', leadDays: [30],
		})

		// Manager: picker rendered and interactive (search wiring armed).
		await page.goto(`/apps/contractcheck/contracts/${c.id}`, { waitUntil: 'domcontentloaded' })
		await expect(page.locator('#cc-detail-loading')).toBeHidden({ timeout: 15_000 })
		await expect(page.locator('#cc-doc-picker')).toBeVisible()
		await expect(page.locator('#cc-doc-search')).toBeVisible()

		// Viewer: the control is a dead end for them — searchFiles 403s and
		// linkDocument 404s — so it must not render and must not be wired.
		const ctx2 = await browser.newContext()
		const page2 = await ctx2.newPage()
		const fileSearches = []
		page2.on('request', (r) => {
			if (r.url().includes('/api/files/search')) fileSearches.push(r.url())
		})
		await login(page2, viewer)
		await page2.goto(`/apps/contractcheck/contracts/${c.id}`, { waitUntil: 'domcontentloaded' })
		await expect(page2.locator('#cc-detail-loading')).toBeHidden({ timeout: 15_000 })
		await expect(page2.locator('#cc-hero-title')).toHaveText(title)
		await expect(page2.locator('#cc-doc-picker')).toBeHidden()
		expect(fileSearches).toEqual([])
		// Regression: the sibling cost form stays hidden for viewers too.
		await expect(page2.locator('#cc-cost-form')).toBeHidden()
		await ctx2.close()

		await archiveContract(page, c.id)
	})

	test('viewer deep-links to contract forms redirect to read surfaces', async ({ page, browser }) => {
		test.skip(!viewer, 'Requires NC_E2E_* credentials')
		await login(page, admin)
		const title = uniqueTitle('FormGate')
		await page.goto('/apps/contractcheck/', { waitUntil: 'domcontentloaded' })
		const c = await apiPost(page, '/api/contracts', {
			title, type: 'rent', scope: 'org', status: 'draft',
			startDate: '2026-01-01', endDate: '2028-12-31',
			termKind: 'fixed', noticeValue: 3, noticeUnit: 'months',
			noticeAnchor: 'contract_end', leadDays: [30],
		})

		// Manager regression: /edit still renders the real form.
		await page.goto(`/apps/contractcheck/contracts/${c.id}/edit`, { waitUntil: 'domcontentloaded' })
		await expect(page.locator('#cc-contract-form')).toBeVisible({ timeout: 15_000 })

		const ctx2 = await browser.newContext()
		const page2 = await ctx2.newPage()
		await login(page2, viewer)
		// /contracts/{id}/edit → the read surface (viewer can act there).
		await page2.goto(`/apps/contractcheck/contracts/${c.id}/edit`, { waitUntil: 'domcontentloaded' })
		await expect(page2).toHaveURL(new RegExp(`/contracts/${c.id}$`), { timeout: 15_000 })
		await expect(page2.locator('#cc-detail-loading')).toBeHidden({ timeout: 15_000 })
		await expect(page2.locator('#cc-hero-title')).toHaveText(title)
		await expect(page2.locator('#cc-contract-form')).toHaveCount(0)
		// /contracts/new → dashboard (same convention as /import).
		await page2.goto('/apps/contractcheck/contracts/new', { waitUntil: 'domcontentloaded' })
		await expect(page2).toHaveURL(/\/dashboard$/, { timeout: 15_000 })
		await ctx2.close()

		await archiveContract(page, c.id)
	})
})
