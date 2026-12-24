// @ts-check
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const composeDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

/** DB password: env override, nextcloud/.env dev value, or CI default. */
function dbPassword() {
	if (process.env.NCDEV_MYSQL_PASSWORD) return process.env.NCDEV_MYSQL_PASSWORD
	for (const envFile of [resolve(composeDir, '.env'), resolve(composeDir, '..', '.env')]) {
		if (!existsSync(envFile)) continue
		for (const line of readFileSync(envFile, 'utf8').split('\n')) {
			const trimmed = line.trim()
			if (!trimmed || trimmed.startsWith('#')) continue
			const eq = trimmed.indexOf('=')
			if (eq <= 0) continue
			if (trimmed.slice(0, eq).trim() === 'NCDEV_MYSQL_PASSWORD') {
				return trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '')
			}
		}
	}
	return 'nextcloud_password'
}

/**
 * Stack helpers for the mariadb dev stack (:8081) — `php occ` and SQL against
 * the compose services from nextcloud/. Used by specs that must drive the
 * background-job queue or assert persisted rows directly.
 */

/** Run `php occ <args>` as www-data. @param {string[]} args */
export function occ(args, env = {}) {
	const envFlags = Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`])
	return execFileSync('docker', ['compose', 'exec', '-T', ...envFlags, '-u', 'www-data', 'nextcloud', 'php', 'occ', ...args], {
		cwd: composeDir, stdio: 'pipe', timeout: 60000, encoding: 'utf8',
	})
}

/** Run SQL against the stack database. Returns trimmed stdout. */
export function queryDb(sql) {
	return execFileSync('docker', ['compose', 'exec', '-T', 'mariadb',
		'mariadb', '-N', '-unextcloud', `-p${dbPassword()}`, 'nextcloud', '-e', sql], {
		cwd: composeDir, stdio: 'pipe', timeout: 30000, encoding: 'utf8',
	}).trim()
}

/** Best-effort queryDb that swallows a missing/unreachable stack. */
export function queryDbSafe(sql) {
	try {
		return queryDb(sql)
	} catch {
		return ''
	}
}
