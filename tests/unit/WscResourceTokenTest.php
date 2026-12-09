<?php

namespace Tests\Unit;

use App\Controllers\Api\LauncherController;
use App\Services\WscLauncherToken;
use App\Services\WscOidcService;
use CodeIgniter\Test\CIUnitTestCase;
use RuntimeException;

/**
 * SSO-ONEAUTH on main: the client sends `resource` (RFC 8707) on authorize and token requests, the access token must be
 * an RFC 9068 at+jwt for that resource (typ, iss, aud, exp, client_id), it is kept server-side, and the launcher maps
 * Cloud Admin me/apps without hard-coded tiles. Fake IdP; nothing leaves the process.
 */
final class WscResourceTokenTest extends CIUnitTestCase
{
    private const ISS = 'https://auth.example.test';
    private const RES = 'https://aistudio.example.test/api';
    private static $key;
    private array $form = [];
    private ?string $accessToken = null;

    protected function setUp(): void
    {
        parent::setUp();
        cache()->clean();
        self::$key ??= openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
    }

    private function oidc(string $resource = self::RES): WscOidcService
    {
        return new WscOidcService(['issuer' => self::ISS, 'client_id' => 'aistudio', 'client_secret' => 's3cret',
            'redirect_uri' => 'https://aistudio.example.test/api/auth/wsc/callback', 'resource' => $resource],
            fn (string $m, string $url, array $form = []) => $this->idp($m, $url, $form));
    }

    private function idp(string $method, string $url, array $form): array
    {
        if ($url === self::ISS . '/.well-known/openid-configuration') {
            return [200, json_encode(['issuer' => self::ISS, 'authorization_endpoint' => self::ISS . '/oauth/authorize', 'token_endpoint' => self::ISS . '/oauth/token', 'jwks_uri' => self::ISS . '/oauth/jwks'])];
        }
        if ($url === self::ISS . '/oauth/jwks') {
            $d = openssl_pkey_get_details(self::$key)['rsa'];
            return [200, json_encode(['keys' => [['kty' => 'RSA', 'kid' => 'k1', 'alg' => 'RS256', 'n' => WscOidcService::b64u($d['n']), 'e' => WscOidcService::b64u($d['e'])]]])];
        }
        if ($url === self::ISS . '/oauth/token' && $method === 'POST') {
            $this->form = $form;
            return [200, json_encode(['id_token' => $this->sign(['iss' => self::ISS, 'aud' => 'aistudio', 'sub' => 'u1', 'nonce' => 'n1', 'iat' => time(), 'exp' => time() + 300]), 'access_token' => $this->accessToken])];
        }
        return [404, ''];
    }

    private function sign(array $claims, string $typ = 'JWT'): string
    {
        $h = WscOidcService::b64u(json_encode(['alg' => 'RS256', 'kid' => 'k1', 'typ' => $typ]));
        $b = WscOidcService::b64u(json_encode($claims));
        openssl_sign("{$h}.{$b}", $sig, self::$key, OPENSSL_ALGO_SHA256);
        return "{$h}.{$b}." . WscOidcService::b64u($sig);
    }

    private function at(array $over = [], string $typ = 'at+jwt'): string
    {
        return $this->sign($over + ['iss' => self::ISS, 'aud' => self::RES, 'sub' => 'u1', 'client_id' => 'aistudio', 'scope' => 'openid', 'iat' => time(), 'exp' => time() + 600], $typ);
    }

    public function testAuthorizeAndTokenRequestsSendTheResource(): void
    {
        parse_str((string) parse_url($this->oidc()->authorizeUrl('s', 'n1', 'c'), PHP_URL_QUERY), $q);
        $this->assertSame(self::RES, $q['resource']);
        $this->accessToken = $this->at();
        $oidc = $this->oidc();
        $oidc->exchange('code', 'verifier', 'n1');
        $this->assertSame(self::RES, $this->form['resource']);
        $this->assertSame($this->accessToken, $oidc->lastAccessToken()['token']);
    }

    public function testNoResourceConfiguredAsksForNoAccessToken(): void
    {
        parse_str((string) parse_url($this->oidc('')->authorizeUrl('s', 'n1', 'c'), PHP_URL_QUERY), $q);
        $this->assertArrayNotHasKey('resource', $q);
        $oidc = $this->oidc('');
        $oidc->exchange('code', 'verifier', 'n1');
        $this->assertArrayNotHasKey('resource', $this->form);
        $this->assertNull($oidc->lastAccessToken());
    }

    /** @return iterable<string, array{0: callable(self): string}> */
    public static function badTokens(): iterable
    {
        yield 'plain JWT typ' => [fn (self $t) => $t->at([], 'JWT')];
        yield 'wrong audience' => [fn (self $t) => $t->at(['aud' => 'https://other.example.test/api'])];
        yield 'other client' => [fn (self $t) => $t->at(['client_id' => 'someone-else'])];
        yield 'expired' => [fn (self $t) => $t->at(['exp' => time() - 120])];
        yield 'wrong issuer' => [fn (self $t) => $t->at(['iss' => 'https://evil.example.test'])];
        yield 'missing' => [fn (self $t) => ''];
        yield 'bad signature' => [fn (self $t) => substr($t->at(), 0, -4) . 'AAAA'];
    }

    /** @dataProvider badTokens */
    public function testTheSignInFailsUnlessTheAccessTokenIsAnAtJwtForOurResource(callable $make): void
    {
        $this->accessToken = $make($this);
        $this->expectException(RuntimeException::class);
        $this->oidc()->exchange('code', 'verifier', 'n1');
    }

    public function testTokenIsKeptServerSideUntilItsExpiryAndForgottenOnSignOut(): void
    {
        WscLauncherToken::put(7, ['token' => 'a.b.c', 'exp' => time() + 600]);
        $this->assertSame('a.b.c', WscLauncherToken::get(7));
        $this->assertNull(WscLauncherToken::get(8));
        WscLauncherToken::forget(7);
        $this->assertNull(WscLauncherToken::get(7));
        WscLauncherToken::put(9, ['token' => 'x.y.z', 'exp' => time() + 10]);
        $this->assertNull(WscLauncherToken::get(9), 'a token about to expire is not kept');
        WscLauncherToken::put(9, null);
        $this->assertNull(WscLauncherToken::get(9));
    }

    public function testLauncherMapsMeAppsAndDropsUnsafeRows(): void
    {
        $feed = LauncherController::toFeed([
            'audience'  => 'customer',
            'mine'      => [['id' => 'crm', 'name' => 'CRM', 'url' => 'https://crm.example.test/', 'icon' => 'https://crm.example.test/i.svg'], ['id' => 'bad', 'name' => 'Bad', 'url' => 'javascript:alert(1)']],
            'available' => [['id' => 'hr', 'name' => 'HR', 'url' => 'https://hr.example.test/', 'icon' => 'http://insecure/i.svg'], ['id' => 'crm', 'name' => 'dup', 'url' => 'https://dup.example.test/']],
        ]);
        $this->assertSame([
            ['id' => 'crm', 'name' => 'CRM', 'url' => 'https://crm.example.test/', 'icon' => 'https://crm.example.test/i.svg', 'group' => 'Your apps'],
            ['id' => 'hr', 'name' => 'HR', 'url' => 'https://hr.example.test/', 'group' => 'More WorkSuite apps'],
        ], $feed['apps']);
        $this->assertSame([], LauncherController::toFeed([])['apps'], 'no hard-coded tiles');
    }
}
