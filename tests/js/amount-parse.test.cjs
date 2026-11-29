#!/usr/bin/env node
/**
 * Contract pin for parseAmount()/fmtCents() negative-amount support
 * (2026-11-29 feature: credits / recurring incoming payments net against
 * a contract's bound costs — server validate() accepts signed cents, so
 * the web form parser must too).
 *
 * Contract:
 *   1. A leading '-' yields negative integer cents in every accepted
 *      decimal/grouping format (de + en).
 *   2. Sign placement stays strict: '--5', '5-', '-', '+5' are invalid.
 *   3. '-0' normalizes to 0 (JSON.stringify(-0) === '0' but Object.is
 *      distinguishes it — normalize so the wire never carries -0).
 *   4. fmtCents renders negative cents without throwing and keeps the
 *      minus sign visible.
 *
 * Run: node tests/js/amount-parse.test.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');

let failures = 0;
function assert(cond, msg) {
	if (!cond) {
		failures += 1;
		process.stderr.write('FAIL: ' + msg + '\n');
	}
}

const sandbox = { window: { OC: {} }, OC: {} };
vm.createContext(sandbox);
vm.runInContext(SRC, sandbox, { filename: 'js/app.js' });
const CC = sandbox.window.CC;

// 1. Negative input → negative cents, all accepted spellings.
const negCases = [
	['-49.90', -4990],
	['-49,90', -4990],
	['-1.234,56', -123456], // de grouping
	['-1,234.56', -123456], // en grouping
	[' -49,90 ', -4990],    // surrounding whitespace
	['-5', -500],
];
negCases.forEach(function ([raw, want]) {
	const got = CC.parseAmount(raw);
	assert(got === want, 'parseAmount(' + JSON.stringify(raw) + ') → ' + got + ', want ' + want);
});

// 2. Malformed signs still rejected.
['--5', '5-', '-', '+5', '-abc', '-1.234', '49,90-'].forEach(function (raw) {
	const got = CC.parseAmount(raw);
	assert(got === null, 'parseAmount(' + JSON.stringify(raw) + ') → ' + got + ', want null');
});

// 3. '-0' / '-0,00' normalize to +0, never -0 on the wire.
['-0', '-0,00', '-0.00'].forEach(function (raw) {
	const got = CC.parseAmount(raw);
	assert(Object.is(got, 0), 'parseAmount(' + JSON.stringify(raw) + ') → ' + got + ', want +0 (not -0)');
});

// 4. fmtCents keeps negatives readable (currency or fallback branch).
{
	const s = CC.fmtCents(-4990, 'EUR');
	assert(typeof s === 'string' && s.indexOf('49') !== -1,
		'fmtCents(-4990) lost the digits: ' + JSON.stringify(s));
	assert(/[-−]/.test(s), 'fmtCents(-4990) lost the minus sign: ' + JSON.stringify(s));
}

if (failures) {
	process.stderr.write(failures + ' failure(s)\n');
	process.exit(1);
}
process.stdout.write('amount-parse: all assertions passed\n');
