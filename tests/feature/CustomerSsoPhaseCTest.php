<?php

namespace Tests\Feature;

use App\Controllers\Api\AuthController;
use App\Services\CustomerSsoService;
use App\Services\JwtService;
use App\Services\WscOidcService;
use CodeIgniter\Config\Services;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * SSO Phase C: customers continue with WorkSuite ID, against a fake IdP (discovery, JWKS, token endpoint) and
 * a fake mailer. Nothing leaves the process.
 */
final class CustomerSsoPhaseCTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;
    protected $refresh = false;

    private const AUTH     = 'https://auth.example.test';
    private const CUSTOMER = 'customer-aistudio';
    private const STAFF    = 'staff-aistudio';
    private static $key;
    private array $claims = [];
    /** @var list<array{0: string, 1: string, 2: string}> */
    private array $mails = [];
    /** A fresh customer address per test: the per-email sign-in throttle outlives cache()->clean(). */
    private string $cust;

    protected function setUp(): void
    {
        parent::setUp();
        cache()->clean();
        Services::resetSingle('response'); // cookies set by an earlier test's response must not show up here
        self::$key ??= openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        $forge = \Config\Database::forge($this->DBGroup);
        foreach (['roles', 'users', 'role_permissions', 'permissions', 'audit_logs', 'wsc_seen_jti', 'wsc_ended_sessions'] as $t) $forge->dropTable($t, true);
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
            'two_factor_required' => ['type' => 'INTEGER', 'default' => 0], 'token_version' => ['type' => 'INTEGER', 'default' => 0],
            'wsc_sub' => ['type' => 'VARCHAR', 'constraint' => 191, 'null' => true], 'managed_by_wsc' => ['type' => 'INTEGER', 'default' => 0],
            'wsc_disabled' => ['type' => 'INTEGER', 'default' => 0],
            'created_at' => ['type' => 'DATETIME', 'null' => true], 'updated_at' => ['type' => 'DATETIME', 'null' => true], 'deleted_at' => ['type' => 'DATETIME', 'null' => true],
        ])->addKey('id', true)->createTable('users');
        $forge->addField([
            'id' => ['type' => 'INTEGER', 'auto_increment' => true], 'user_id' => ['type' => 'INTEGER', 'null' => true],
            'user_name' => ['type' => 'VARCHAR', 'constraint' => 120, 'null' => true], 'action' => ['type' => 'VARCHAR', 'constraint' => 120],
            'method' => ['type' => 'VARCHAR', 'constraint' => 8, 'null' => true], 'path' => ['type' => 'VARCHAR', 'constraint' => 191, 'null' => true],
            'status' => ['type' => 'INTEGER', 'null' => true], 'ip' => ['type' => 'VARCHAR', 'constraint' => 64, 'null' => true],
            'meta' => ['type' => 'TEXT', 'null' => true], 'created_at' => ['type' => 'DATETIME', 'null' => true],
        ])->addKey('id', true)->createTable('audit_logs');
        $forge->addField(['jti' => ['type' => 'VARCHAR', 'constraint' => 191], 'expires_at' => ['type' => 'DATETIME']])->addKey('jti', true)->createTable('wsc_seen_jti');
        $forge->addField(['id' => ['type' => 'INTEGER', 'auto_increment' => true], 'sid' => ['type' => 'VARCHAR', 'constraint' => 191, 'null' => true],
            'user_id' => ['type' => 'INTEGER', 'null' => true], 'client' => ['type' => 'VARCHAR', 'constraint' => 16, 'null' => true],
            'ended_at' => ['type' => 'DATETIME'], 'expires_at' => ['type' => 'DATETIME']])
            ->addKey('id', true)->createTable('wsc_ended_sessions');
        // 1 super_admin, 2 viewer, 3 admin, 4 customer
        $this->db->table('roles')->insertBatch([['name' => 'super_admin', 'label' => 'Super admin'], ['name' => 'viewer', 'label' => 'Viewer'],
            ['name' => 'admin', 'label' => 'Admin'], ['name' => 'customer', 'label' => 'Customer']]);
        $this->cust = 'cust.' . bin2hex(random_bytes(4)) . '@example.com';
        $this->db->table('users')->insert(['name' => 'Admin', 'email' => 'admin@example.com', 'password_hash' => password_hash('correct horse', PASSWORD_DEFAULT),
            'role_id' => 1, 'status' => 'active', 'token_version' => 0]);
        $this->db->table('users')->insert(['name' => 'Customer', 'email' => $this->cust, 'password_hash' => password_hash('cust pass', PASSWORD_DEFAULT),
            'role_id' => 4, 'status' => 'active', 'token_version' => 0]);
        $this->mails = [];
        $this->useCustomers('oneauth_optional');
        Services::injectMock('wscOidc', new WscOidcService(['issuer' => self::AUTH, 'client_id' => self::STAFF, 'client_secret' => 's3cret',
            'redirect_uri' => 'https://aistudio.example.test/api/auth/wsc/callback', 'accepted_issuers' => [self::AUTH]], fn ($m, $u, $f = []) => $this->idp($m, $u, $f)));
    }

    protected function tearDown(): void
    {
        Services::resetSingle('customerSso');
        Services::resetSingle('wscOidc');
        parent::tearDown();
    }

    private function useCustomers(string $policy, string $breakglass = '', array $over = []): void
    {
        Services::injectMock('customerSso', new CustomerSsoService(new WscOidcService($over + [
            'issuer' => self::AUTH, 'client_id' => self::CUSTOMER, 'client_secret' => 'c-secret',
            'redirect_uri' => 'https://aistudio.example.test/api/auth/wsc/customer/callback', 'accepted_issuers' => [self::AUTH],
        ], fn ($m, $u, $f = []) => $this->idp($m, $u, $f)), $policy, $breakglass, function (string $to, string $subject, string $body): bool {
            $this->mails[] = [$to, $subject, $body];
            return true;
        }));
    }

    private function idp(string $method, string $url, array $form): array
    {
        if ($url === self::AUTH . '/.well-known/openid-configuration') {
            return [200, json_encode(['issuer' => self::AUTH, 'authorization_endpoint' => self::AUTH . '/oauth/authorize',
                'token_endpoint' => self::AUTH . '/oauth/token', 'jwks_uri' => self::AUTH . '/oauth/jwks'])];
        }
        if ($url === self::AUTH . '/oauth/jwks') {
            $d = openssl_pkey_get_details(self::$key)['rsa'];
            return [200, json_encode(['keys' => [['kty' => 'RSA', 'kid' => 'k1', 'alg' => 'RS256', 'n' => WscOidcService::b64u($d['n']), 'e' => WscOidcService::b64u($d['e'])]]])];
        }
        if ($url === self::AUTH . '/oauth/token' && $method === 'POST') {
            if ($form['code'] !== 'good-code' || $form['client_id'] !== self::CUSTOMER || $form['client_secret'] !== 'c-secret' || ($form['code_verifier'] ?? '') === '') {
                return [400, '{"error":"invalid_grant"}'];
            }
            return [200, json_encode(['id_token' => $this->sign($this->claims)])];
        }
        return [404, ''];
    }

    private function sign(array $claims): string
    {
        $h = WscOidcService::b64u(json_encode(['alg' => 'RS256', 'kid' => 'k1']));
        $b = WscOidcService::b64u(json_encode($claims));
        openssl_sign("{$h}.{$b}", $sig, self::$key, OPENSSL_ALGO_SHA256);
        return "{$h}.{$b}." . WscOidcService::b64u($sig);
    }

    /** Start a flow; returns [state, nonce, authorize query]. The state cookie is put on the next request. */
    private function begin(string $query = 'from=/chat'): array
    {
        $res = $this->get('api/auth/wsc/customer/start?' . $query);
        $loc = $res->response()->getHeaderLine('Location');
        $this->assertStringStartsWith(self::AUTH . '/oauth/authorize?', $loc);
        parse_str(parse_url($loc, PHP_URL_QUERY), $q);
        service('superglobals')->setCookie(CustomerSsoService::STATE_COOKIE, $res->response()->getCookie(CustomerSsoService::STATE_COOKIE)->getValue());
        return [$q['state'], $q['nonce'], $q];
    }

    private function idToken(string $nonce, array $over = []): void
    {
        $this->claims = $over + ['iss' => self::AUTH, 'aud' => self::CUSTOMER, 'sub' => 'cust-1', 'email' => 'New.Person@Example.com',
            'email_verified' => true, 'name' => 'New Person', 'nonce' => $nonce, 'sid' => 'csid-1', 'iat' => time(), 'exp' => time() + 300];
    }

    private function back(string $state)
    {
        $res = $this->get('api/auth/wsc/customer/callback?code=good-code&state=' . rawurlencode($state));
        service('superglobals')->unsetCookie(CustomerSsoService::STATE_COOKIE);
        return $res;
    }

    /** Continue with WorkSuite ID end to end with $claims; returns the callback response. */
    private function continueWith(array $claims = [])
    {
        [$state, $nonce] = $this->begin();
        $this->idToken($nonce, $claims);
        return $this->back($state);
    }

    /** @return array{0: string, 1: array<string, string>} path and query of the redirect */
    private function loc($res): array
    {
        $u = parse_url($res->response()->getHeaderLine('Location'));
        parse_str((string) ($u['query'] ?? ''), $q);
        return [$u['path'] ?? '', $q];
    }

    private function refreshCookie($res): ?array
    {
        $c = $res->response()->getCookie(AuthController::REFRESH_COOKIE);
        return $c && $c->getValue() !== '' ? (new JwtService())->decode($c->getValue()) : null;
    }

    private function user(string $email): ?object
    {
        return $this->db->table('users')->where('email', strtolower($email))->get()->getRow();
    }

    private function audited(string $action): bool
    {
        return $this->db->table('audit_logs')->like('action', 'wsc customer ' . $action, 'after')->countAllResults() > 0;
    }

    /** A pending link for the existing customer; returns the link cookie, put on later requests. */
    private function pendingLink(string $sub = 'cust-3'): string
    {
        $res = $this->continueWith(['email' => strtoupper($this->cust), 'sub' => $sub]);
        $this->assertSame('/login/link', $this->loc($res)[0]);
        $this->assertNull($this->refreshCookie($res));
        $link = $res->response()->getCookie(CustomerSsoService::LINK_COOKIE)->getValue();
        service('superglobals')->setCookie(CustomerSsoService::LINK_COOKIE, $link);
        return $link;
    }

    // --- switches -----------------------------------------------------------------------------------------

    public function testLocalIsTheDefaultAndRefusesStartCallbackAndLink(): void
    {
        $this->assertSame('local', (new CustomerSsoService(new WscOidcService(['issuer' => self::AUTH, 'client_id' => 'c', 'client_secret' => 's', 'redirect_uri' => 'https://x.test/cb'])))->policy());
        $this->assertSame('oneauth_required', (new CustomerSsoService(new WscOidcService(['issuer' => self::AUTH, 'client_id' => 'c', 'client_secret' => 's', 'redirect_uri' => 'https://x.test/cb']), 'Required'))->policy());
        $this->assertSame('local', (new CustomerSsoService(new WscOidcService(['issuer' => self::AUTH, 'client_id' => '', 'client_secret' => 's', 'redirect_uri' => 'https://x.test/cb']), 'oneauth_optional'))->policy());
        $this->assertSame('https://auth.worksuitecloud.com', WscOidcService::customerFromEnv()->issuer());

        [$state, $nonce] = $this->begin(); // started while on
        $this->useCustomers('local');
        $this->assertSame(['enabled' => false, 'policy' => 'local'], json_decode($this->get('api/auth/wsc/customer/config')->getJSON(), true)['data']);
        [$path, $q] = $this->loc($this->get('api/auth/wsc/customer/start'));
        $this->assertSame('/login', $path);
        $this->assertStringContainsString('not turned on', $q['wsc_error']);
        $this->idToken($nonce);
        $this->assertStringContainsString('not turned on', $this->loc($this->back($state))[1]['wsc_error']);
        $this->assertNull($this->user('new.person@example.com'));
        $this->get('api/auth/wsc/customer/link')->assertStatus(404);
    }

    public function testStartUsesPkceNonceStateAndPromptCreateForSignUp(): void
    {
        $this->assertSame(['enabled' => true, 'policy' => 'oneauth_optional'], json_decode($this->get('api/auth/wsc/customer/config')->getJSON(), true)['data']);
        [, , $q] = $this->begin('signup=1&from=/api-keys');
        $this->assertSame([self::CUSTOMER, 'code', 'openid email profile', 'S256', 'create'], [$q['client_id'], $q['response_type'], $q['scope'], $q['code_challenge_method'], $q['prompt']]);
        $this->assertNotEmpty($q['nonce']);
        [, , $q] = $this->begin();
        $this->assertArrayNotHasKey('prompt', $q);
    }

    public function testStateMustBeThisBrowsersAndSingleUse(): void
    {
        [$state, $nonce] = $this->begin();
        service('superglobals')->unsetCookie(CustomerSsoService::STATE_COOKIE);
        $this->idToken($nonce);
        $this->assertStringContainsString('expired', $this->loc($this->get('api/auth/wsc/customer/callback?code=good-code&state=' . $state))[1]['wsc_error']);
        service('superglobals')->setCookie(CustomerSsoService::STATE_COOKIE, $state);
        $this->assertStringContainsString('expired', $this->loc($this->back($state))[1]['wsc_error']); // used up
        $this->assertNull($this->user('new.person@example.com'));
    }

    // --- linking --------------------------------------------------------------------------------------------

    public function testANewAddressCreatesALinkedCustomerAndSignsIn(): void
    {
        $res = $this->continueWith(['next' => 'ignored']);
        $this->assertSame(['/login', ['wsc' => 'ok', 'from' => '/chat']], $this->loc($res));
        $u = $this->user('new.person@example.com');
        $this->assertSame(['New Person', 4, 'cust-1', 'active', CustomerSsoService::NO_PASSWORD, 0], [$u->name, (int) $u->role_id, $u->wsc_sub, $u->status, $u->password_hash, (int) $u->managed_by_wsc]);
        $p = $this->refreshCookie($res);
        $this->assertSame([(int) $u->id, 1, 'customer', 'csid-1', self::AUTH], [$p['sub'], $p['wsc'], $p['wsc_client'], $p['wsc_sid'], $p['wsc_iss']]);
        $this->assertTrue($this->audited('created'));
        // The refreshed access token keeps the customer marker.
        $access = json_decode($this->withBodyFormat('json')->post('api/auth/refresh', ['refresh_token' => $res->response()->getCookie(AuthController::REFRESH_COOKIE)->getValue()])->getJSON(), true)['data']['access_token'];
        $this->assertSame('customer', (new JwtService())->decode($access)['wsc_client']);
    }

    public function testALinkedCustomerSignsIn(): void
    {
        $this->db->table('users')->where('id', 2)->update(['wsc_sub' => 'cust-2']);
        $res = $this->continueWith(['sub' => 'cust-2', 'email' => 'changed.there@example.com']);
        $this->assertSame('ok', $this->loc($res)[1]['wsc'] ?? null);
        $this->assertSame(2, $this->refreshCookie($res)['sub']);
        $this->assertSame(2, $this->db->table('users')->countAllResults());
        $this->assertTrue($this->audited('sign-in'));
    }

    public function testTheSameAddressUnlinkedIsPendingAndNotSignedIn(): void
    {
        $this->pendingLink();
        $this->assertNull($this->user($this->cust)->wsc_sub);
        $this->assertSame(2, $this->db->table('users')->countAllResults());
        $this->assertTrue($this->audited('link pending'));
        $info = json_decode($this->get('api/auth/wsc/customer/link')->getJSON(), true)['data'];
        $this->assertSame(['email' => $this->cust, 'has_password' => true, 'needs_code' => false], $info);
    }

    public function testThePasswordProofLinksAndSignsIn(): void
    {
        $this->pendingLink();
        $this->withBodyFormat('json')->post('api/auth/wsc/customer/link/password', ['password' => 'wrong'])->assertStatus(401);
        $this->assertNull($this->user($this->cust)->wsc_sub);
        $this->assertTrue($this->audited('link failed (password)'));
        $res = $this->withBodyFormat('json')->post('api/auth/wsc/customer/link/password', ['password' => 'cust pass']);
        $res->assertStatus(200);
        $this->assertSame(['linked' => true, 'next' => '/chat'], json_decode($res->getJSON(), true)['data']);
        $this->assertSame('cust-3', $this->user($this->cust)->wsc_sub);
        $this->assertSame(['customer', 'csid-1'], [$this->refreshCookie($res)['wsc_client'], $this->refreshCookie($res)['wsc_sid']]);
        $this->assertTrue($this->audited('linked (password)'));
        // The pending link is used up.
        $this->withBodyFormat('json')->post('api/auth/wsc/customer/link/password', ['password' => 'cust pass'])->assertStatus(404);
    }

    public function testThePasswordProofNeedsTheTwoStepCodeWhenOn(): void
    {
        $this->db->table('users')->where('id', 2)->update(['totp_enabled_at' => date('Y-m-d H:i:s')]);
        $this->pendingLink();
        $this->assertTrue(json_decode($this->get('api/auth/wsc/customer/link')->getJSON(), true)['data']['needs_code']);
        $this->withBodyFormat('json')->post('api/auth/wsc/customer/link/password', ['password' => 'cust pass', 'code' => '000000'])->assertStatus(422);
        $this->assertNull($this->user($this->cust)->wsc_sub);
    }

    public function testTheEmailProofLinksButAnotherBrowserIsNotSignedIn(): void
    {
        $this->pendingLink();
        $this->post('api/auth/wsc/customer/link/email')->assertStatus(202);
        $this->assertCount(1, $this->mails);
        [$to, , $body] = $this->mails[0];
        $this->assertSame($this->cust, $to);
        $this->assertSame(1, preg_match('#(https://aistudio\.example\.test/api/auth/wsc/customer/link/confirm\?token=)(\S+)#', $body, $m));
        $token = rawurldecode($m[2]);

        service('superglobals')->unsetCookie(CustomerSsoService::LINK_COOKIE); // another browser
        $res = $this->get('api/auth/wsc/customer/link/confirm?token=' . rawurlencode($token));
        $this->assertSame(['/login', ['wsc_linked' => '1']], $this->loc($res));
        $this->assertNull($this->refreshCookie($res));
        $this->assertSame('cust-3', $this->user($this->cust)->wsc_sub);
        $this->assertTrue($this->audited('linked (email)'));
        // Single use.
        $this->assertStringContainsString('expired', $this->loc($this->get('api/auth/wsc/customer/link/confirm?token=' . rawurlencode($token)))[1]['wsc_error']);
    }

    public function testTheEmailProofInTheSameBrowserSignsIn(): void
    {
        $this->pendingLink();
        $this->post('api/auth/wsc/customer/link/email')->assertStatus(202);
        preg_match('#token=(\S+)#', $this->mails[0][2], $m);
        $res = $this->get('api/auth/wsc/customer/link/confirm?token=' . $m[1]);
        $this->assertSame(['/login', ['wsc' => 'ok', 'from' => '/chat']], $this->loc($res));
        $this->assertSame([2, 'customer'], [$this->refreshCookie($res)['sub'], $this->refreshCookie($res)['wsc_client']]);
    }

    public function testTheEmailProofIsRateLimited(): void
    {
        $this->pendingLink();
        for ($i = 0; $i < 3; $i++) $this->post('api/auth/wsc/customer/link/email')->assertStatus(202);
        $this->post('api/auth/wsc/customer/link/email')->assertStatus(429);
    }

    public function testAStaffAddressOrSubjectIsRefused(): void
    {
        [$path, $q] = $this->loc($this->continueWith(['email' => 'ADMIN@example.com', 'sub' => 'cust-7']));
        $this->assertSame('/login', $path);
        $this->assertStringContainsString('staff account', $q['wsc_error']);
        $this->assertNull($this->user('admin@example.com')->wsc_sub);
        $this->assertTrue($this->audited('refused (staff_account)'));
        // Since 1.45.0 (unified auth kit) the message names the staff button by its label.
        $this->assertStringContainsString('staff "Continue with WorkSuite ID" button', $this->loc($this->continueWith(['sub' => 'staff:3']))[1]['wsc_error']);
        $this->assertNull($this->user('new.person@example.com'));
    }

    public function testAnAccountLinkedToAnotherSubjectIsRefused(): void
    {
        $this->db->table('users')->where('id', 2)->update(['wsc_sub' => 'cust-other']);
        $q = $this->loc($this->continueWith(['email' => $this->cust, 'sub' => 'cust-9']))[1];
        $this->assertStringContainsString('another WorkSuite ID', $q['wsc_error']);
        $this->assertSame('cust-other', $this->user($this->cust)->wsc_sub);
        $this->assertTrue($this->audited('refused (linked_elsewhere)'));
    }

    public function testAnUnverifiedEmailOrABadTokenIsRefused(): void
    {
        foreach ([['email_verified' => false], ['email_verified' => 'true'], ['aud' => self::STAFF], ['nonce' => 'other'], ['iss' => 'https://evil.test'], ['exp' => time() - 3600]] as $bad) {
            $this->assertArrayHasKey('wsc_error', $this->loc($this->continueWith($bad))[1], json_encode($bad));
        }
        $this->assertNull($this->user('new.person@example.com'));
    }

    // --- oneauth_required -----------------------------------------------------------------------------------

    private function login(string $email, string $password)
    {
        return $this->withBodyFormat('json')->post('api/auth/login', ['email' => $email, 'password' => $password]);
    }

    public function testRequiredRefusesPasswordForEveryCustomer(): void
    {
        $never = 'never.' . bin2hex(random_bytes(4)) . '@example.com';
        $this->db->table('users')->insert(['name' => 'Never', 'email' => $never, 'password_hash' => password_hash('never pass', PASSWORD_DEFAULT), 'role_id' => 4, 'status' => 'active']);
        $this->db->table('users')->where('id', 2)->update(['wsc_sub' => 'cust-2']);
        $this->db->table('users')->where('id', 1)->update(['wsc_sub' => 'staff:3']); // staff: WSC_SSO_POLICY (optional) governs

        $this->useCustomers('oneauth_required');
        $res = $this->login($this->cust, 'cust pass');
        $res->assertStatus(403);
        $this->assertSame(CustomerSsoService::REQUIRED_MESSAGE, json_decode($res->getJSON(), true)['message']);
        $this->login($never, 'never pass')->assertStatus(403);              // never linked: continues with WorkSuite ID and proves it there
        $this->login('admin@example.com', 'correct horse')->assertStatus(200); // staff
        // Passkey sign-in is refused through the same check (localSignInRefused); WorkSuite ID still signs in.
        $this->assertSame('ok', $this->loc($this->continueWith(['sub' => 'cust-2', 'email' => $this->cust]))[1]['wsc'] ?? null);

        $this->useCustomers('oneauth_required', 'someone@example.com, ' . strtoupper($this->cust));
        $this->login($this->cust, 'cust pass')->assertStatus(403);          // no customer break-glass (retired; WSC_SSO_BREAKGLASS is the one path)
        $this->useCustomers('oneauth_preferred');
        $this->assertFalse(service('customerSso')->refusesLocalSignIn((array) $this->user($this->cust)));
    }

    // --- back-channel logout --------------------------------------------------------------------------------

    private function logoutToken(array $over = [], array $drop = []): string
    {
        $c = $over + ['iss' => self::AUTH, 'aud' => self::CUSTOMER, 'iat' => time(), 'exp' => time() + 120, 'jti' => bin2hex(random_bytes(8)),
            'events' => [WscOidcService::LOGOUT_EVENT => new \stdClass()], 'sub' => 'cust-1', 'sid' => 'csid-1'];
        foreach ($drop as $k) unset($c[$k]);
        return $this->sign($c);
    }

    private function refresh(string $token)
    {
        return $this->withBodyFormat('json')->post('api/auth/refresh', ['refresh_token' => $token]);
    }

    /** A customer session (sign-in through WorkSuite ID with $sid) and a staff session sharing that sid. */
    private function sessions(string $sid = 'csid-1'): array
    {
        $customer = $this->continueWith(['sid' => $sid])->response()->getCookie(AuthController::REFRESH_COOKIE)->getValue();
        $staff    = (new JwtService())->generateRefreshToken(1, 0, ['wsc' => 1, 'wsc_sid' => $sid]);
        return [$customer, $staff];
    }

    public function testBackchannelForTheStaffClientIsRefusedAndSidEndsOnlyCustomerSessions(): void
    {
        [$customer, $staff] = $this->sessions();
        $res = $this->post('api/auth/wsc/customer/backchannel-logout', ['logout_token' => $this->logoutToken(['aud' => self::STAFF])]);
        $res->assertStatus(400);
        $this->assertSame(['error' => 'invalid_request'], json_decode($res->getJSON(), true));
        $this->refresh($customer)->assertStatus(200);

        $res = $this->post('api/auth/wsc/customer/backchannel-logout', ['logout_token' => $this->logoutToken()]);
        $res->assertStatus(200);
        $this->assertStringContainsString('no-store', $res->response()->getHeaderLine('Cache-Control'));
        $this->refresh($customer)->assertStatus(401);
        $this->refresh($staff)->assertStatus(200); // the same sid on the staff client is untouched
    }

    public function testAStaffLogoutTokenNeverEndsCustomerSessions(): void
    {
        [$customer, $staff] = $this->sessions();
        $this->post('api/auth/wsc/backchannel-logout', ['logout_token' => $this->logoutToken(['aud' => self::CUSTOMER])])->assertStatus(400);
        $this->post('api/auth/wsc/backchannel-logout', ['logout_token' => $this->logoutToken(['aud' => self::STAFF])])->assertStatus(200);
        $this->refresh($staff)->assertStatus(401);
        $this->refresh($customer)->assertStatus(200);
    }

    public function testBackchannelBySubEndsThatCustomersSessionsAndWorksUnderLocal(): void
    {
        [$customer, $staff] = $this->sessions();
        $this->useCustomers('local');
        $this->post('api/auth/wsc/customer/backchannel-logout', ['logout_token' => $this->logoutToken([], ['sid'])])->assertStatus(200);
        $this->refresh($customer)->assertStatus(401);
        $this->refresh($staff)->assertStatus(200);
        // Not configured at all: the endpoint is off.
        $this->useCustomers('oneauth_optional', '', ['client_id' => '']);
        $this->post('api/auth/wsc/customer/backchannel-logout', ['logout_token' => $this->logoutToken()])->assertStatus(404);
    }

    public function testBackchannelRefusesBadAndReplayedTokens(): void
    {
        [$customer] = $this->sessions();
        foreach ([
            'nonce'     => $this->logoutToken(['nonce' => 'n']),
            'old iat'   => $this->logoutToken(['iat' => time() - 600, 'exp' => time() + 60]),
            'expired'   => $this->logoutToken(['exp' => time() - 10]),
            'no event'  => $this->logoutToken([], ['events']),
            'no subsid' => $this->logoutToken([], ['sub', 'sid']),
            'issuer'    => $this->logoutToken(['iss' => 'https://evil.test']),
        ] as $why => $token) {
            $this->assertSame(400, $this->post('api/auth/wsc/customer/backchannel-logout', ['logout_token' => $token])->response()->getStatusCode(), $why);
        }
        $this->refresh($customer)->assertStatus(200);
        $once = $this->logoutToken(['jti' => 'once', 'sid' => 'other-sid']);
        $this->post('api/auth/wsc/customer/backchannel-logout', ['logout_token' => $once])->assertStatus(200);
        $this->post('api/auth/wsc/customer/backchannel-logout', ['logout_token' => $once])->assertStatus(400);
    }
}
