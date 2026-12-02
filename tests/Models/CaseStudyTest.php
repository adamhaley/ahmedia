<?php

namespace Tests\Models;

use App\Models\CaseStudy;
use Generator;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

#[CoversClass(CaseStudy::class)]
class CaseStudyTest extends TestCase
{
    public static function builtPeriodProvider(): Generator
    {
        yield 'months in one year' => ['2025-02-01', '2025-04-01', 'Feb–Apr 2025'];
        yield 'across a year end' => ['2025-11-01', '2026-01-15', 'Nov 2025 – Jan 2026'];
        yield 'within one month' => ['2026-08-03', '2026-08-28', 'Aug 2026'];
        yield 'only a launch date' => [null, '2023-10-01', 'Oct 2023'];
        yield 'no dates' => [null, null, null];
    }

    #[Test]
    #[DataProvider('builtPeriodProvider')]
    public function it_describes_when_the_project_was_built(?string $startedAt, ?string $completedAt, ?string $expected): void
    {
        $caseStudy = new CaseStudy(['started_at' => $startedAt, 'completed_at' => $completedAt]);

        $this->assertSame($expected, $caseStudy->builtPeriod());
    }
}
