<?php

namespace Tests\Unit;

use CodeIgniter\CodeIgniter;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Validation\FormatRules;

/**
 * CodeIgniter 4.7.7 is the floor: it fixes GHSA-fwrw-3m6c-cwjh, GHSA-844g-vp44-q5q7,
 * GHSA-r6ww-xrh2-fhv4, GHSA-c588-m3r4-fr4j, GHSA-xvgh-pg9q-6xg7 and GHSA-9mvf-vfhw-368r.
 * A lock-file downgrade fails here instead of silently reopening them.
 *
 * @internal
 */
final class FrameworkVersionTest extends CIUnitTestCase
{
    public function testFrameworkIsAtLeast477(): void
    {
        $this->assertTrue(
            version_compare(CodeIgniter::CI_VERSION, '4.7.7', '>='),
            'CodeIgniter ' . CodeIgniter::CI_VERSION . ' is older than 4.7.7'
        );
    }

    public function testNumericRuleRejectsLongDigitRunQuickly(): void
    {
        $rules = new FormatRules();
        $value = str_repeat('7', 80_000) . 'x';
        $start = hrtime(true);

        $this->assertFalse($rules->numeric($value));
        $this->assertFalse($rules->decimal($value));
        $this->assertLessThan(2_000, (hrtime(true) - $start) / 1_000_000, 'numeric/decimal took over 2 s (GHSA-xvgh-pg9q-6xg7)');
    }
}
