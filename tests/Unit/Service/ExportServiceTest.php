<?php

declare(strict_types=1);

/**
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\ContractCheck\Tests\Unit\Service;

use OCA\ContractCheck\Service\AccessService;
use OCA\ContractCheck\Service\Clock;
use OCA\ContractCheck\Service\ContractService;
use OCA\ContractCheck\Service\DeadlineService;
use OCA\ContractCheck\Service\ExportService;
use OCP\IL10N;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;

final class ExportServiceTest extends TestCase
{
	private ContractService&MockObject $contracts;
	private DeadlineService&MockObject $deadlines;
	private AccessService&MockObject $access;

	protected function setUp(): void
	{
		$this->contracts = $this->createMock(ContractService::class);
		$this->deadlines = $this->createMock(DeadlineService::class);
		$this->access = $this->createMock(AccessService::class);
	}

	private function catalogL10n(string $locale): IL10N&MockObject
	{
		$translations = json_decode(
			(string)file_get_contents(__DIR__ . '/../../../l10n/' . $locale . '.json'),
			true,
			512,
			JSON_THROW_ON_ERROR
		)['translations'];
		$l10n = $this->createMock(IL10N::class);
		$l10n->method('t')->willReturnCallback(
			static function (string $text, array $params = []) use ($translations): string {
				$value = $translations[$text] ?? $text;
				return $params === [] ? (string)$value : vsprintf((string)$value, $params);
			}
		);

		return $l10n;
	}

	private function service(string $locale): ExportService
	{
		$clock = $this->createMock(Clock::class);
		$clock->method('now')->willReturn(new \DateTimeImmutable('2027-06-01 12:00:00', new \DateTimeZone('UTC')));

		return new ExportService(
			$this->contracts,
			$this->deadlines,
			$this->access,
			$clock,
			$this->catalogL10n($locale),
		);
	}

	private function fixtureRow(): array
	{
		return [
			'refNo' => 'R-1',
			'title' => 'Office lease',
			'type' => 'lease',
			'partnerName' => 'Acme',
			'ownerUid' => 'alice',
			'scope' => 'managers',
			'status' => 'active',
			'startDate' => '2027-01-01',
			'endDate' => '2027-12-31',
			'termKind' => 'fixed',
			'costCenter' => 'OPS',
			'tags' => [],
			'deadline' => ['cancelBy' => '2027-09-30', 'effectiveAt' => '2027-12-31'],
			'costs' => ['annual_cents' => ['EUR' => 120000]],
		];
	}

	private function prepareFixture(): void
	{
		$this->contracts->method('listForUser')->willReturn([]);
		$this->deadlines->method('serializeMany')->willReturn([$this->fixtureRow()]);
		$this->access->method('canViewCosts')->with('alice')->willReturn(true);
	}

	public static function localizedCsvHeaders(): iterable
	{
		yield 'da' => ['da', 'Reference;Titel;Type;Modpart;Ejer;Synlighed;Status;Startdato;Slut;Løbetid;Opsig senest;Gældende fra;Omkostningssted;Mærker;Omkostninger pr. år;Valuta (ISO 4217)'];
		yield 'nb' => ['nb', 'Referanse;Tittel;Type;Motpart;Eier;Synlighet;Status;Startdato;Slutt;Løpetid;Si opp innen;Gjelder fra;Kostnadssted;Merker;Kostnader per år;Valuta (ISO 4217)'];
	}

	/** @dataProvider localizedCsvHeaders */
	public function testCsvHeaderIsLocalized(string $locale, string $expectedHeader): void
	{
		$this->prepareFixture();
		$csv = $this->service($locale)->buildCsv('alice');
		$firstLine = strtok(substr($csv, 3), "\r\n");

		self::assertSame($expectedHeader, $firstLine);
		self::assertStringNotContainsString('Ref;Title;Type', $firstLine);
	}

	public static function localizedPdfMarkers(): iterable
	{
		yield 'da' => ['da', 'Kontraktregister', 'Genereret 2027-06-01 12:00', ['Ref.', 'Titel', 'Modpart', 'Slut', 'Opsig sene.', 'Årlig']];
		yield 'nb' => ['nb', 'Kontraktsregister', 'Generert 2027-06-01 12:00', ['Ref.', 'Tittel', 'Motpart', 'Slutt', 'Si opp inn.', 'Årlig']];
	}

	/** @dataProvider localizedPdfMarkers */
	public function testPdfHeaderIsLocalized(string $locale, string $title, string $note, array $columns): void
	{
		$this->prepareFixture();
		$pdf = $this->service($locale)->buildPdf('alice');

		self::assertStringContainsString(self::pdfBytes($title), $pdf);
		self::assertStringContainsString(self::pdfBytes($note), $pdf);
		foreach ($columns as $column) {
			self::assertStringContainsString(self::pdfBytes($column), $pdf);
		}
		self::assertStringNotContainsString('Reference no.', $pdf);
		self::assertStringNotContainsString('Cancel by', $pdf);
	}

	private static function pdfBytes(string $text): string
	{
		$out = iconv('UTF-8', 'ISO-8859-1//TRANSLIT//IGNORE', $text);
		self::assertIsString($out);

		return $out;
	}

}
