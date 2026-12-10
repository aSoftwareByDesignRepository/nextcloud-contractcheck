// @ts-check
/**
 * ATLAS responsive-card content geometry pin.
 *
 * Card-transformed rows must keep long field content, badges, atomic values,
 * and row actions inside their own cell/card at phone/tablet widths. The
 * original family defect squeezed primary text into per-letter stacks and let
 * nowrap badges cross the card boundary while only action buttons were measured.
 *
 * The spec owns its viewport matrix, so it runs once in chromium-1280 even
 * though the app-level projects also include phone/store widths.
 */
import { test, expect } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { login, credsFromEnv } from './helpers/auth.js'
import { apiPost, apiCall, archiveContract } from './helpers/api.js'
import { provisionManager, deprovisionUser } from './helpers/theme.js'

const WIDTHS = [320, 375, 768, 1024, 1280]
const OUT_DIR = process.env.CC_RESPONSIVE_CARD_PROOF_DIR || 'test-results/responsive-card-content'
const APP = '/apps/contractcheck'
const SURFACES = [
	{
		name: 'contracts',
		path: '/contracts',
		table: '#cc-contracts-table',
		ready: '#cc-contracts-body tr',
		loading: '#cc-contracts-loading',
		search: '#cc-contract-search',
	},
	{
		name: 'parties',
		path: '/parties',
		table: '#cc-parties-table',
		ready: '#cc-parties-body tr',
		loading: null,
		search: '#cc-party-search',
	},
	{
		name: 'audit',
		path: '/audit',
		table: '#cc-audit-table',
		ready: '#cc-audit-body tr',
		loading: null,
		search: null,
	},
]

const seed = { contractId: 0, partyId: 0, marker: '' }
let mgr = null
let ownsFixtureUser = false

async function measureCards(page, surface) {
	return await page.evaluate((surfaceName) => {
		const table = document.querySelector(surfaceName.table)
		if (!table) return { rows: [], pageMetrics: { missingTable: true } }
		const wrap = table.closest('.cc-table-wrap') || table.closest('.table-container') || table.parentElement
		const wrapRect = wrap ? wrap.getBoundingClientRect() : table.getBoundingClientRect()
		const app = document.querySelector('#app-content')
		const doc = document.documentElement
		const body = document.body
		const pageMetrics = {
			viewportWidth: window.innerWidth,
			documentClientWidth: doc.clientWidth,
			documentScrollWidth: doc.scrollWidth,
			bodyScrollWidth: body ? body.scrollWidth : 0,
			appClientWidth: app ? app.clientWidth : 0,
			appScrollWidth: app ? app.scrollWidth : 0,
			wrapClientWidth: wrap ? wrap.clientWidth : 0,
			wrapScrollWidth: wrap ? wrap.scrollWidth : 0,
		}

		function outside(inner, outer, tolerance = 1) {
			return inner.left < outer.left - tolerance
				|| inner.right > outer.right + tolerance
				|| inner.top < outer.top - tolerance
				|| inner.bottom > outer.bottom + tolerance
		}

		function visibleTextNodeRects(td) {
			const walker = document.createTreeWalker(td, NodeFilter.SHOW_TEXT, {
				acceptNode(node) {
					return node.textContent && node.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
				},
			})
			const out = []
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				const range = document.createRange()
				range.selectNodeContents(node)
				for (const rect of Array.from(range.getClientRects())) {
					if (rect.width > 0 && rect.height > 0) {
						out.push({ text: node.textContent.trim(), rect })
					}
				}
				range.detach()
			}
			return out
		}

		const rows = []
		for (const [rowIndex, row] of Array.from(table.querySelectorAll('tbody tr')).slice(0, 8).entries()) {
			const rowRect = row.getBoundingClientRect()
			for (const [cellIndex, td] of Array.from(row.querySelectorAll('td')).entries()) {
				const r = td.getBoundingClientRect()
				if (r.width <= 0 || r.height <= 0) continue
				const cs = getComputedStyle(td)
				const rec = {
					rowIndex,
					cellIndex,
					label: td.getAttribute('data-label') || '',
					className: td.className || '',
					display: cs.display,
					flexDirection: cs.flexDirection,
					flexWrap: cs.flexWrap,
					whiteSpace: cs.whiteSpace,
					overflowWrap: cs.overflowWrap,
					minWidth: cs.minWidth,
					cellOutsideRow: outside(r, rowRect),
					cellOutsideWrap: outside(r, wrapRect),
					badgeOutside: 0,
					childOutside: 0,
					textOutside: 0,
					perLetter: 0,
					atomicSplit: 0,
					actionOutside: 0,
					actionTooSmall: 0,
					verticalVoid: false,
				}

				if (cs.display === 'flex' && cs.flexDirection === 'column') {
					const beforeCs = getComputedStyle(td, '::before')
					const basis = beforeCs.flexBasis
					if (basis !== 'auto' && (!basis.endsWith('px') || parseFloat(basis) > 32)) rec.verticalVoid = true
					const visibleChildren = Array.from(td.children).filter((el) => {
						const er = el.getBoundingClientRect()
						return er.width > 0 && er.height > 0
					})
					if (visibleChildren.length > 0) {
						const gap = visibleChildren[0].getBoundingClientRect().top - r.top
						if (gap > 64) rec.verticalVoid = true
					}
				}

				for (const child of Array.from(td.children)) {
					const cr = child.getBoundingClientRect()
					if (cr.width > 0 && cr.height > 0 && outside(cr, r)) rec.childOutside++
				}
				for (const badge of Array.from(td.querySelectorAll('.cc-badge'))) {
					const br = badge.getBoundingClientRect()
					if (br.width > 0 && br.height > 0 && outside(br, r)) rec.badgeOutside++
				}
				for (const item of visibleTextNodeRects(td)) {
					if (outside(item.rect, r)) rec.textOutside++
				}
				for (const el of Array.from(td.querySelectorAll('time, .cc-badge, .cc-num'))) {
					const er = el.getBoundingClientRect()
					const ecs = getComputedStyle(el)
					const font = parseFloat(ecs.fontSize) || 14
					const line = parseFloat(ecs.lineHeight) || font * 1.2
					const text = (el.textContent || '').trim()
					const lineBoxes = el.getClientRects ? el.getClientRects().length : 1
					if (text && !/\s/.test(text) && (lineBoxes > 1 || er.height > line * 2.4)) rec.atomicSplit++
					if (er.right > r.right + 1 || er.left < r.left - 1) rec.badgeOutside++
				}
				for (const el of Array.from(td.querySelectorAll('a.cc-link, strong, b'))) {
					const er = el.getBoundingClientRect()
					const ecs = getComputedStyle(el)
					const font = parseFloat(ecs.fontSize) || 14
					const line = parseFloat(ecs.lineHeight) || font * 1.2
					const lines = er.height / Math.max(line, 1)
					const primaryText = (el.textContent || '').trim()
					if (primaryText.length >= 8 && lines > 2.2 && er.width < font * 2.8) rec.perLetter++
				}
				for (const action of Array.from(td.querySelectorAll('td.cc-table__actions a, td.cc-table__actions button, .cc-table__actions a, .cc-table__actions button'))) {
					const ar = action.getBoundingClientRect()
					if (ar.width <= 0 || ar.height <= 0) continue
					if (outside(ar, r) || outside(ar, rowRect)) rec.actionOutside++
					if (window.innerWidth <= 768 && ar.height < 43.5) rec.actionTooSmall++
				}
				rows.push(rec)
			}
		}
		return { rows, pageMetrics }
	}, surface)
}

async function gotoAndMeasure(page, surface, marker, width) {
	await page.goto(`${APP}${surface.path}`, { waitUntil: 'domcontentloaded' })
	await page.waitForSelector('#cc-main-content', { timeout: 30_000 })
	if (surface.search) {
		await page.locator(surface.search).fill(marker)
	}
	await expect(page.locator(surface.ready).first()).toBeVisible({ timeout: 30_000 })
	if (surface.search) {
		await expect(page.locator(surface.table).locator('tbody')).toContainText(marker, { timeout: 15_000 })
	}
	if (surface.loading) {
		await page.locator(surface.loading).waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {})
	}
	await page.waitForLoadState('networkidle').catch(() => {})
	const measured = await measureCards(page, surface)
	const bad = measured.rows.filter((r) => (
		r.cellOutsideRow || r.cellOutsideWrap || r.badgeOutside || r.childOutside
		|| r.textOutside || r.perLetter || r.atomicSplit || r.actionOutside || r.actionTooSmall || r.verticalVoid
	))
	const mobileCards = measured.rows.filter((r) => r.display === 'flex')
	const computedBad = width <= 768
		? mobileCards.filter((r) => (
			r.flexWrap !== 'wrap'
			|| r.whiteSpace !== 'normal'
			|| r.overflowWrap !== 'break-word'
			|| r.minWidth !== '0px'
		))
		: []
	const horizontal = {
		documentOverflow: measured.pageMetrics.documentScrollWidth - measured.pageMetrics.viewportWidth,
		appOverflow: measured.pageMetrics.appScrollWidth - measured.pageMetrics.appClientWidth,
		wrapOverflow: measured.pageMetrics.wrapScrollWidth - measured.pageMetrics.wrapClientWidth,
	}
	const horizontalBad = Object.entries(horizontal)
		.filter(([, overflow]) => overflow > 1)
		.map(([kind, overflow]) => ({ kind, overflow }))

	mkdirSync(OUT_DIR, { recursive: true })
	const stem = `${surface.name}-${width}`
	writeFileSync(join(OUT_DIR, `${stem}.json`), JSON.stringify({
		surface: surface.name,
		width,
		marker,
		pageMetrics: measured.pageMetrics,
		horizontal,
		rows: measured.rows,
		bad,
		computedBad,
		horizontalBad,
	}, null, 2))
	const wrap = page.locator(surface.table).first()
	await wrap.evaluate((el) => el.scrollIntoView({ block: 'start', inline: 'nearest' })).catch(() => {})
	await page.screenshot({ path: join(OUT_DIR, `${stem}.png`), fullPage: false })
	return { bad, computedBad, horizontalBad, rowCount: measured.rows.length }
}

test.use({ trace: 'off' })

test.describe('responsive card content geometry', () => {
	test.setTimeout(240_000)
	test.beforeEach(async ({}, testInfo) => {
		test.skip(testInfo.project.name !== 'chromium-1280', 'width matrix runs once — viewports are set per leg')
	})

	test.beforeAll(async ({ browser }, testInfo) => {
		if (testInfo.project.name !== 'chromium-1280') return
		const envAdmin = credsFromEnv('ADMIN')
		if (envAdmin) {
			mgr = { uid: envAdmin.username, password: envAdmin.password }
		} else {
			mgr = provisionManager()
			ownsFixtureUser = true
		}
		const entropy = `${Date.now().toString(36)}-${process.pid.toString(36)}-${Math.random().toString(36).slice(2, 10)}`
		const marker = `rcc-${entropy}`
		const longToken = `X${entropy.replace(/[^a-zA-Z0-9]/g, '')}${'Q'.repeat(64)}`
		const ctx = await browser.newContext()
		const page = await ctx.newPage()
		try {
			await login(page, { username: mgr.uid, password: mgr.password })
			await page.goto(`${APP}/`, { waitUntil: 'domcontentloaded' })
			const party = await apiPost(page, '/api/parties', {
				name: `RCC ${marker} ${longToken}`,
				contactName: `Contact ${longToken}`,
				contactEmail: `cc-${entropy.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 40)}@example.com`,
			})
			seed.partyId = party.id
			seed.marker = marker
			const contract = await apiPost(page, '/api/contracts', {
				title: `RCC ${marker} ${longToken}`,
				type: 'rent', scope: 'org', status: 'draft', partnerId: seed.partyId,
				refNo: `RCC-${longToken}`, costCenter: marker,
				startDate: '2026-01-01', endDate: '2028-12-31',
				termKind: 'fixed', renewalValue: 12, renewalUnit: 'months',
				noticeValue: 3, noticeUnit: 'months', noticeAnchor: 'contract_end',
				leadDays: [30, 7], notes: 'Responsive-card geometry seed — archived after proof.',
			})
			seed.contractId = contract.id
			await apiPost(page, `/api/contracts/${seed.contractId}/costs`, {
				label: `Geometry ${longToken}`, amountCents: 120000, currency: 'EUR',
				interval: 'monthly', validFrom: '2026-01-01',
			})
			await apiPost(page, `/api/contracts/${seed.contractId}/transition`, {
				action: 'activate', revision: contract.revision,
			})
		} finally {
			await ctx.close()
		}
	})

	test.afterAll(async ({ browser }, testInfo) => {
		if (testInfo.project.name !== 'chromium-1280') return
		const ctx = await browser.newContext()
		const page = await ctx.newPage()
		try {
			if (mgr) {
				await login(page, { username: mgr.uid, password: mgr.password })
				await page.goto(`${APP}/`, { waitUntil: 'domcontentloaded' })
				if (seed.contractId) await archiveContract(page, seed.contractId).catch(() => {})
				if (seed.partyId) await apiCall(page, 'POST', `/api/parties/${seed.partyId}/archive`).catch(() => {})
			}
		} finally {
			await ctx.close()
			if (ownsFixtureUser) deprovisionUser(mgr?.uid)
			mgr = null
		}
	})

	for (const width of WIDTHS) {
		test(`long content, badges, and actions stay inside cards at ${width}px`, async ({ page }) => {
			await login(page, { username: mgr.uid, password: mgr.password })
			await page.setViewportSize({ width, height: width < 500 ? 700 : 900 })
			const failures = []
			for (const surface of SURFACES) {
				const result = await gotoAndMeasure(page, surface, seed.marker, width)
				expect(result.rowCount, `${surface.name} must render measurable cells`).toBeGreaterThan(0)
				if (result.bad.length || result.computedBad.length || result.horizontalBad.length) {
					failures.push({
						surface: surface.name,
						bad: result.bad,
						computedBad: result.computedBad,
						horizontalBad: result.horizontalBad,
					})
				}
			}
			expect(failures, `responsive-card geometry failures at ${width}px`).toEqual([])
		})
	}
})
