<?php

namespace Tests\Feature;

use App\Services\JwtService;
use App\Services\TotpService;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * Adding an authenticator (the enforced set-up at sign-in and Account → Security): the otpauth URI, the
 * ±1 step window and replay, "Start over" rotating the secret and killing the old one, no-store, the rate
 * limits, and that the secret never reaches the logs, the audit trail or a readable token.
 */
final class TotpSetupTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;
    protected $refresh = false;

    private string $email = '';

    protected function setUp(): void
    {
        parent::setUp();
        cache()->clean();
        unset($_SERVER['ci_jwt_payload']);
        $forge = \Config\Database::forge($this->DBGroup);
        foreach (['roles', 'users', 'role_permissions', 'permissions', 'audit_logs', 'user_recovery_codes'] as $t) $forge->dropTable($t, true);
        $forge->addField(['id' => ['type' => 'INTEGER', 'auto_increment' => true], 'name' => ['type' => 'VARCHAR', 'constraint' => 64], 'label' => ['type' => 'VARCHAR', 'constraint' => 100]])
            ->addKey('id', true)->createTable('roles');
        $forge->addField(['id' => ['type' => 'INTEGER', 'auto_increment' => true], 'name' => ['type' => 'VARCHAR', 'constraint' => 120]])
            ->addKey('id', true)->createTable('permissions');
        $forge->addField(['id' => ['type' => 'INTEGER', 'auto_increment' => true], 'role_id' => ['type' => 'INTEGER'], 'permission_id' => ['type' => 'INTEGER']])
            ->addKey('id', true)->createTable('role_permissions');
        $forge->addField([
            'id' => ['type' => 'INTEGER', 'auto_increment' => true], 'name' => ['type' => 'VARCHAR', 'constraint' => 120],
            'email' => ['type' => 'VARCHAR', 'constraint' => 191], 'password_hash' => ['type' => 'VARCHAR', 'constraint' => 255],
            'role_id' => ['type' => 'INTEGER', 'null' => true], 'avatar' => ['type' => 'VARCHAR', 'constraint' => 255, 'null' => true],
            'status' => ['type' => 'VARCHAR', 'constraint' => 20, 'default' => 'active'],
            'last_login_at' => ['type' => 'DATETIME', 'null' => true], 'totp_secret' => ['type' => 'TEXT', 'null' => true],
            'totp_enabled_at' => ['type' => 'DATETIME', 'null' => true], 'totp_last_step' => ['type' => 'INTEGER', 'null' => true],
            'two_factor_required' => ['type' => 'INTEGER', 'default' => 0], 'token_version' => ['type' => 'INTEGER', 'default' => 0], 'managed_by_wsc' => ['type' => 'INTEGER', 'default' => 0],
            'created_at' => ['type' => 'DATETIME', 'null' => true], 'updated_at' => ['type' => 'DATETIME', 'null' => true], 'deleted_at' => ['type' => 'DATETIME', 'null' => true],
        ])->addKey('id', true)->createTable('users');
        $forge->addField([
            'id' => ['type' => 'INTEGER', 'auto_increment' => true], 'user_id' => ['type' => 'INTEGER', 'null' => true],
            'user_name' => ['type' => 'VARCHAR', 'constraint' => 120, 'null' => true], 'action' => ['type' => 'VARCHAR', 'constraint' => 120],
            'method' => ['type' => 'VARCHAR', 'constraint' => 8, 'null' => true], 'path' => ['type' => 'VARCHAR', 'constraint' => 191, 'null' => true],
            'status' => ['type' => 'INTEGER', 'null' => true], 'ip' => ['type' => 'VARCHAR', 'constraint' => 64, 'null' => true],
            'meta' => ['type' => 'TEXT', 'null' => true], 'created_at' => ['type' => 'DATETIME', 'null' => true],
        ])->addKey('id', true)->createTable('audit_logs');
        $forge->addField([
            'id' => ['type' => 'INTEGER', 'auto_increment' => true], 'user_id' => ['type' => 'INTEGER'],
            'code_hash' => ['type' => 'VARCHAR', 'constraint' => 64], 'used_at' => ['type' => 'DATETIME', 'null' => true],
            'created_at' => ['type' => 'DATETIME', 'null' => true],
        ])->addKey('id', true)->createTable('user_recovery_codes');
        $this->db->table('roles')->insertBatch([['name' => 'super_admin', 'label' => 'Super admin'], ['name' => 'viewer', 'label' => 'Viewer']]);
        // A fresh address and id per test: the per-email and per-user limiters outlive cache()->clean().
        $this->email = 'totp-' . bin2hex(random_bytes(4)) . '@example.com';
        $this->db->table('users')->insert([
            'id' => random_int(1000, 999999999), 'name' => 'Owner', 'email' => $this->email, 'password_hash' => password_hash('correct horse', PASSWORD_DEFAULT),
            'role_id' => 1, 'status' => 'active', 'token_version' => 0, 'two_factor_required' => 1,
        ]);
    }

    /** The code an authenticator shows for $secret at 30 s step $step. */
    private static function codeAt(string $secret, int $step): string
    {
        $m = new \ReflectionMethod(TotpService::class, 'at');
        return $m->invoke(new TotpService(), $secret, $step);
    }

    private static function now(): int
    {
        return intdiv(time(), 30);
    }

    private function json($res): array
    {
        return json_decode($res->getJSON(), true);
    }

    /** Password step of an enforced set-up: the mfa_token. */
    private function mfaToken(): string
    {
        $d = $this->json($this->withBodyFormat('json')->post('api/auth/login', ['email' => $this->email, 'password' => 'correct horse']))['data'];
        $this->assertTrue($d['mfa_setup_required'] ?? false);
        return $d['mfa_token'];
    }

    private function beginSetup(string $mfa)
    {
        return $this->withBodyFormat('json')->post('api/auth/mfa/setup', ['mfa_token' => $mfa]);
    }

    private function confirm(string $mfa, string $setupToken, string $code)
    {
        return $this->withBodyFormat('json')->post('api/auth/mfa/setup/confirm', ['mfa_token' => $mfa, 'setup_token' => $setupToken, 'code' => $code]);
    }

    public function testSetupAnswersAWorkSuiteOtpauthUriAndIsNoStore(): void
    {
        $res = $this->beginSetup($this->mfaToken());
        $res->assertStatus(200);
        $this->assertStringContainsString('no-store', $res->response()->getHeaderLine('Cache-Control'));
        $d = $this->json($res)['data'];
        $this->assertMatchesRegularExpression('/^[A-Z2-7]{32}$/', $d['secret']);
        $this->assertSame(
            'otpauth://totp/WorkSuite%3A' . rawurlencode($this->email) . '?secret=' . $d['secret'] . '&issuer=WorkSuite&algorithm=SHA1&digits=6&period=30',
            $d['uri'],
        );
        $this->assertSame(30, $d['period']);
        $this->assertSame(900, $d['expires_in']);
        $this->assertEqualsWithDelta(time(), $d['server_time'], 5);
    }

    public function testTheSetupTokenDoesNotCarryTheSecretInTheClear(): void
    {
        $d = $this->json($this->beginSetup($this->mfaToken()))['data'];
        $body = base64_decode(strtr(explode('.', $d['setup_token'])[1], '-_', '+/'));
        $this->assertStringNotContainsString($d['secret'], $body);
        $this->assertArrayNotHasKey('secret', json_decode($body, true));
    }

    public function testCodesOneStepEitherSideAreAcceptedButTwoAreNot(): void
    {
        $t = new TotpService();
        $s = $t->generateSecret();
        $n = self::now();
        foreach ([-1, 0, 1] as $d) $this->assertNotNull($t->verify($s, self::codeAt($s, $n + $d)), "step {$d}");
        // The ±2 codes are refused (unless, by a 1-in-a-million chance, they equal an accepted one).
        foreach ([-2, 2] as $d) {
            $c = self::codeAt($s, $n + $d);
            if (! in_array($c, [self::codeAt($s, $n - 1), self::codeAt($s, $n), self::codeAt($s, $n + 1)], true)) {
                $this->assertNull($t->verify($s, $c), "step {$d}");
            }
        }
        $this->assertSame(TotpService::WINDOW, 1);
    }

    public function testEnforcedSetupWithASlowPhoneTurnsOnAndHandsOutRecoveryCodes(): void
    {
        $mfa = $this->mfaToken();
        $d   = $this->json($this->beginSetup($mfa))['data'];
        $res = $this->confirm($mfa, $d['setup_token'], self::codeAt($d['secret'], self::now() - 1));
        $res->assertStatus(200);
        $this->assertStringContainsString('no-store', $res->response()->getHeaderLine('Cache-Control'));
        $out = $this->json($res)['data'];
        $this->assertCount(10, $out['recovery_codes']);
        $this->assertNotEmpty($out['access_token']);
        $row = $this->db->table('users')->where('email', $this->email)->get()->getRowArray();
        $this->assertNotNull($row['totp_enabled_at']);
        $this->assertSame(self::now() - 1, (int) $row['totp_last_step']);
    }

    public function testAWrongCodeExplainsTheClockAndGivesTheServerTime(): void
    {
        $mfa = $this->mfaToken();
        $d   = $this->json($this->beginSetup($mfa))['data'];
        $wrong = self::codeAt($d['secret'], self::now()) === '000000' ? '111111' : '000000';
        $res = $this->confirm($mfa, $d['setup_token'], $wrong);
        $res->assertStatus(422);
        $j = $this->json($res);
        $this->assertStringContainsString('date and time automatically', $j['message']);
        $this->assertSame('Invalid code.', $j['data']['code']);
        $this->assertEqualsWithDelta(time(), $j['data']['server_time'], 5);
    }

    public function testConfirmingTwiceWithTheSameTokenAndCodeIsRefused(): void
    {
        $mfa  = $this->mfaToken();
        $d    = $this->json($this->beginSetup($mfa))['data'];
        $code = self::codeAt($d['secret'], self::now());
        $this->confirm($mfa, $d['setup_token'], $code)->assertStatus(200);
        $again = $this->confirm($mfa, $d['setup_token'], $code);
        $this->assertContains($again->response()->getStatusCode(), [401, 409]);
        $this->assertSame(10, $this->db->table('user_recovery_codes')->countAllResults(), 'one set of codes only');
    }

    public function testTheSetupCodeCannotBeReplayedToSignIn(): void
    {
        $mfa  = $this->mfaToken();
        $d    = $this->json($this->beginSetup($mfa))['data'];
        $code = self::codeAt($d['secret'], self::now() + 1); // the newest step the window accepts
        $this->confirm($mfa, $d['setup_token'], $code)->assertStatus(200);

        $login = $this->json($this->withBodyFormat('json')->post('api/auth/login', ['email' => $this->email, 'password' => 'correct horse']))['data'];
        $this->assertTrue($login['mfa_required']);
        $this->withBodyFormat('json')->post('api/auth/mfa', ['mfa_token' => $login['mfa_token'], 'code' => $code])->assertStatus(422);
    }

    public function testSignInCodeIsSingleUse(): void
    {
        $t = new TotpService();
        $s = $t->generateSecret();
        $id = (int) $this->db->table('users')->where('email', $this->email)->get()->getRow()->id;
        $t->enable($id, $s, self::now() - 2);
        $code = self::codeAt($s, self::now());

        $first = $this->json($this->withBodyFormat('json')->post('api/auth/login', ['email' => $this->email, 'password' => 'correct horse']))['data'];
        $this->withBodyFormat('json')->post('api/auth/mfa', ['mfa_token' => $first['mfa_token'], 'code' => $code])->assertStatus(200);
        $second = $this->json($this->withBodyFormat('json')->post('api/auth/login', ['email' => $this->email, 'password' => 'correct horse']))['data'];
        $this->withBodyFormat('json')->post('api/auth/mfa', ['mfa_token' => $second['mfa_token'], 'code' => $code])->assertStatus(422);
    }

    public function testStartOverIssuesANewSecretAndKillsTheOldOne(): void
    {
        $mfa = $this->mfaToken();
        $old = $this->json($this->beginSetup($mfa))['data'];
        $new = $this->json($this->beginSetup($mfa))['data'];
        $this->assertNotSame($old['secret'], $new['secret']);

        // The old (say, photographed) key no longer works, even with a correct code for it.
        $res = $this->confirm($mfa, $old['setup_token'], self::codeAt($old['secret'], self::now()));
        $res->assertStatus(409);
        $this->assertSame('expired', $this->json($res)['data']['setup']);
        $this->assertNull($this->db->table('users')->where('email', $this->email)->get()->getRow()->totp_enabled_at);

        $this->confirm($mfa, $new['setup_token'], self::codeAt($new['secret'], self::now()))->assertStatus(200);
    }

    public function testAPre147SetupTokenWithAClearSecretIsRefused(): void
    {
        $mfa = $this->mfaToken();
        $this->beginSetup($mfa); // a pending set-up exists
        $id  = (int) $this->db->table('users')->where('email', $this->email)->get()->getRow()->id;
        $legacy = (new JwtService())->generateStepToken('totp_setup', ['sub' => $id, 'secret' => 'JBSWY3DPEHPK3PXP'], 900);
        $this->confirm($mfa, $legacy, self::codeAt('JBSWY3DPEHPK3PXP', self::now()))->assertStatus(409);
    }

    public function testStartingSetupIsRateLimited(): void
    {
        $mfa = $this->mfaToken();
        for ($i = 0; $i < 10; $i++) $this->beginSetup($mfa)->assertStatus(200);
        $this->beginSetup($mfa)->assertStatus(429);
    }

    public function testCodeAttemptsAreRateLimited(): void
    {
        $mfa = $this->mfaToken();
        $d   = $this->json($this->beginSetup($mfa))['data'];
        $wrong = self::codeAt($d['secret'], self::now()) === '000000' ? '111111' : '000000';
        for ($i = 0; $i < 5; $i++) $this->confirm($mfa, $d['setup_token'], $wrong)->assertStatus(422);
        $this->confirm($mfa, $d['setup_token'], $wrong)->assertStatus(429);
    }

    public function testAccountSetupRotatesToo(): void
    {
        $id     = (int) $this->db->table('users')->where('email', $this->email)->get()->getRow()->id;
        $access = (new JwtService())->generateAccessToken(['id' => $id, 'email' => $this->email, 'name' => 'Owner', 'role' => 'super_admin', 'token_version' => 0]);
        $h      = ['Authorization' => "Bearer {$access}"];
        $old = $this->json($this->withHeaders($h)->withBodyFormat('json')->post('api/account/security/totp/setup', []))['data'];
        $res = $this->withHeaders($h)->withBodyFormat('json')->post('api/account/security/totp/setup', []);
        $this->assertStringContainsString('no-store', $res->response()->getHeaderLine('Cache-Control'));
        $new = $this->json($res)['data'];
        $this->assertNotSame($old['secret'], $new['secret']);
        $this->withHeaders($h)->withBodyFormat('json')->post('api/account/security/totp/enable', ['setup_token' => $old['setup_token'], 'code' => self::codeAt($old['secret'], self::now())])->assertStatus(422);
        $ok = $this->withHeaders($h)->withBodyFormat('json')->post('api/account/security/totp/enable', ['setup_token' => $new['setup_token'], 'code' => self::codeAt($new['secret'], self::now())]);
        $ok->assertStatus(200);
        $this->assertCount(10, $this->json($ok)['data']['recovery_codes']);
        // Already on: a new set-up is refused rather than silently replacing the authenticator.
        $this->withHeaders($h)->withBodyFormat('json')->post('api/account/security/totp/setup', [])->assertStatus(409);
    }

    public function testTheSecretNeverReachesTheLogsOrTheAuditTrail(): void
    {
        $dir    = WRITEPATH . 'logs/';
        $before = [];
        foreach (glob($dir . '*') ?: [] as $f) $before[$f] = filesize($f);

        $mfa = $this->mfaToken();
        $d   = $this->json($this->beginSetup($mfa))['data'];
        $this->confirm($mfa, $d['setup_token'], '12345')->assertStatus(422);          // malformed
        $this->confirm($mfa, 'not-a-token', '123456')->assertStatus(401);             // expired/forged
        $this->confirm($mfa, $d['setup_token'], self::codeAt($d['secret'], self::now()))->assertStatus(200);

        $new = '';
        foreach (glob($dir . '*') ?: [] as $f) {
            $new .= (string) file_get_contents($f, false, null, $before[$f] ?? 0);
        }
        $this->assertStringNotContainsString($d['secret'], $new);
        $audit = json_encode($this->db->table('audit_logs')->get()->getResultArray());
        $this->assertStringNotContainsString($d['secret'], $audit);
        $this->assertStringNotContainsString($d['setup_token'], $audit);
    }
}
