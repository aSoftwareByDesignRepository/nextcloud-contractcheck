<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Alexander Mäule <info@software-by-design.de>
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\ContractCheck\Controller;

use OCA\ContractCheck\Exception\AppAccessDeniedException;
use OCA\ContractCheck\Exception\ConflictException;
use OCA\ContractCheck\Exception\ForbiddenException;
use OCA\ContractCheck\Exception\NotFoundException;
use OCA\ContractCheck\Exception\StateException;
use OCA\ContractCheck\Exception\ValidationException;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\JSONResponse;
use OCP\DB\Exception as DbException;

/**
 * Canonical JSON envelope (family api-security contract):
 *   ok:      {"success": true, "data": ...}
 *   fail:    {"success": false, "error": "CODE", "message": "...", "fields": {...}}
 *
 * Uniform-404: every "entity not visible" denial — missing, foreign, or
 * out-of-scope — collapses to ONE canonical payload. No existence oracle.
 */
trait ApiJsonTrait
{
	protected function ok(mixed $data = null, int $status = Http::STATUS_OK): JSONResponse
	{
		return new JSONResponse(['success' => true, 'data' => $data], $status, [], JSON_INVALID_UTF8_SUBSTITUTE);
	}

	protected function apiL10n(): ?\OCP\IL10N
	{
		return null;
	}

	protected function apiText(string $text): string
	{
		if ($text === '') {
			return $text;
		}
		try {
			$l10n = $this->apiL10n() ?? \OCP\Util::getL10N('contractcheck');
			return $l10n->t($text);
		} catch (\Throwable) {
			return $text;
		}
	}

	/**
	 * @param array<string, string> $fields
	 * @return array<string, string>
	 */
	protected function apiFields(array $fields): array
	{
		foreach ($fields as $key => $value) {
			$fields[$key] = $this->apiText($value);
		}
		return $fields;
	}

	/**
	 * @param array<string, string> $fields
	 */
	protected function fail(string $error, string $message, array $fields = [], int $status = Http::STATUS_BAD_REQUEST): JSONResponse
	{
		$fields = $this->apiFields($fields);
		return new JSONResponse([
			'success' => false,
			'error' => $error,
			'message' => $this->apiText($message),
			'fields' => $fields === [] ? new \stdClass() : $fields,
		], $status, [], JSON_INVALID_UTF8_SUBSTITUTE);
	}

	protected function notFound(): JSONResponse
	{
		return $this->fail('NOT_FOUND', 'Not found.', [], Http::STATUS_NOT_FOUND);
	}

	protected function fromThrowable(\Throwable $e): JSONResponse
	{
		if ($e instanceof NotFoundException) {
			return $this->notFound();
		}
		if ($e instanceof ValidationException) {
			return $this->fail($e->getErrorCode(), $e->getMessage(), $e->getFields(), Http::STATUS_BAD_REQUEST);
		}
		if ($e instanceof ConflictException) {
			return $this->fail('CONFLICT', $e->getMessage(), [], Http::STATUS_CONFLICT);
		}
		if ($e instanceof StateException) {
			return $this->fail($e->getErrorCode(), $e->getMessage(), [], Http::STATUS_CONFLICT);
		}
		if ($e instanceof ForbiddenException || $e instanceof AppAccessDeniedException) {
			return $this->fail('FORBIDDEN', 'Access denied.', [], Http::STATUS_FORBIDDEN);
		}
		// Unique-index races (concurrent snapshot/audit/link writes that lose
		// the index) are retryable conflicts — never a bare 500.
		if ($e instanceof DbException && $e->getReason() === DbException::REASON_UNIQUE_CONSTRAINT_VIOLATION) {
			return $this->fail('CONFLICT', 'This record changed in the meantime. Reload and try again.', [], Http::STATUS_CONFLICT);
		}

		return $this->fail('SERVER_ERROR', 'Unexpected error', [], Http::STATUS_INTERNAL_SERVER_ERROR);
	}

	/**
	 * Strict boolean for request params — the literal string "false" is
	 * never truthy (family rule §4).
	 */
	protected function paramBool(mixed $v, bool $default = false): bool
	{
		if ($v === null) {
			return $default;
		}
		if (is_bool($v)) {
			return $v;
		}
		if (is_int($v)) {
			return $v === 1;
		}
		if (is_string($v)) {
			return in_array(strtolower($v), ['1', 'true', 'yes'], true);
		}

		return $default;
	}

	/** Strict positive int id — never is_numeric-cast. */
	protected function paramId(mixed $v): ?int
	{
		if (is_int($v) && $v > 0) {
			return $v;
		}
		if (is_string($v) && preg_match('/^\d+$/', $v) === 1) {
			$i = (int)$v;

			return $i > 0 ? $i : null;
		}

		return null;
	}

	/**
	 * CAS token (settings doc version) — unlike paramId, 0 is legal: it is
	 * the pristine never-saved state on a fresh install. Mirrors
	 * ContractService::requireRevision semantics.
	 */
	protected function paramVersion(mixed $v): ?int
	{
		if (is_int($v) && $v >= 0) {
			return $v;
		}
		if (is_string($v) && preg_match('/^\d+$/', $v) === 1) {
			return (int)$v;
		}

		return null;
	}
}
