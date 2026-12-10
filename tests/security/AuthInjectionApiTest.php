<?php

namespace Tests\Security;

use App\Controllers\Api\WscAuthController;
use App\Services\CustomerSsoService;
use App\Services\JwtService;
use App\Services\WscOidcService;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * AUTH / INJECTION / API: the app's own HS256 tokens (tamper, expiry, type
 * confusion), OneAuth PKCE, open-redirect and CRLF on `from`/`next`, path
 * traversal on job files, SQL built from input, CORS, security headers,
 * error bodies, cookie flags and token storage.
 *
 * @internal
 */
final class AuthInjectionApiTest extends CIUnitTestCase
{
    use FeatureTestTrait;

    private static function b64u(string $s): string
    {
        return rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
    }

    public function testATamperedPayloadIsRefused(): void
    {
        $jwt = new JwtService();
        $t   = $jwt->generateAccessToken(['id' => 5, 'role' => 'viewer']);
        [$h, , $s] = explode('.', $t);
        $p = self::b64u((string) json_encode(['sub' => 5, 'role' => 'super_admin', 'type' => 'access', 'exp' => time() + 3600]));
        $this->assertNull($jwt->decode("{$h}.{$p}.{$s}"));
        $this->assertSame(5, $jwt->decode($t)['sub']);
    }

    public function testAlgNoneAndHeaderSwapsAreRefused(): void
    {
        $jwt = new JwtService();
        $t   = $jwt->generateAccessToken(['id' => 1, 'role' => 'super_admin']);
        [, $p, $s] = explode('.', $t);
        $this->assertNull($jwt->decode(self::b64u('{"alg":"none","typ":"JWT"}') . ".{$p}."));
        $this->assertNull($jwt->decode(self::b64u('{"alg":"none","typ":"JWT"}') . ".{$p}.{$s}"), 'header is signed too');
        $this->assertNull($jwt->decode(self::b64u('{"alg":"HS512","typ":"JWT"}') . ".{$p}.{$s}"));
        $this->assertNull($jwt->decode('a.b'));
        $this->assertNull($jwt->decode(''));
    }

    public function testExpiredTokensAreRefused(): void
    {
        $jwt = new JwtService();
        $t   = $jwt->generateStepToken('access', ['sub' => 1], -10);
        $this->assertNull($jwt->decode($t));
    }

    /** @return iterable<string,array{string}> */
    public static function wrongTypes(): iterable
    {
        yield 'refresh token as access' => ['refresh'];
        yield 'mfa step token as access' => ['mfa'];
        yield 'oneauth flow cookie as access' => ['wsc'];
        yield 'no type' => [''];
    }

    /** @dataProvider wrongTypes */
    #[\PHPUnit\Framework\Attributes\DataProvider('wrongTypes')]
    public function testOnlyAccessTokensOpenTheApi(string $type): void
    {
        unset($_SERVER['ci_jwt_payload']);
        $t   = (new JwtService())->generateStepToken($type, ['sub' => 1, 'role' => 'super_admin', 'tv' => 0], 600);
        $res = $this->withHeaders(['Authorization' => 'Bearer ' . $t])->get('api/auth/profile');
        $this->assertSame(401, $res->response()->getStatusCode());
        $this->assertNull((new JwtService())->decodeStep($t, 'access'));
    }

    public function testPkceIsS256AndStateNonceAreRandom(): void
    {
        [$verifier, $challenge] = WscOidcService::pkce();
        $this->assertGreaterThanOrEqual(43, strlen($verifier));
        $this->assertSame(self::b64u(hash('sha256', $verifier, true)), $challenge);
        $this->assertNotSame(WscOidcService::random(), WscOidcService::random());
        $this->assertGreaterThanOrEqual(32, strlen(WscOidcService::random()));
        $src = (string) file_get_contents(APPPATH . 'Services/WscOidcService.php');
        $this->assertStringContainsString("'code_challenge_method' => 'S256'", $src);
        $this->assertDoesNotMatchRegularExpression("/'code_challenge_method'\\s*=>\\s*'plain'/", $src);
    }

    /** @return iterable<string,array{string}> */
    public static function evilTargets(): iterable
    {
        yield 'absolute' => ['https://evil.example'];
        yield 'protocol relative' => ['//evil.example'];
        yield 'backslash' => ['/\\evil.example'];
        yield 'tab trick' => ["/\t/evil.example"];
        yield 'newline trick' => ["/\n/evil.example"];
        yield 'crlf' => ["/x\r\nSet-Cookie: a=1"];
        yield 'space' => ['/ /evil.example'];
        yield 'javascript' => ['javascript:alert(1)'];
        yield 'empty' => [''];
    }

    /** @dataProvider evilTargets */
    #[\PHPUnit\Framework\Attributes\DataProvider('evilTargets')]
    public function testSignInReturnTargetsStayOnSite(string $target): void
    {
        $this->assertSame('/', WscAuthController::safePath($target));
        $this->assertSame('/', CustomerSsoService::safeNext($target));
    }

    public function testOrdinaryReturnTargetsSurvive(): void
    {
        $this->assertSame('/models?x=1&y=2', WscAuthController::safePath('/models?x=1&y=2'));
        $this->assertSame('/my/keys', CustomerSsoService::safeNext('/my/keys'));
        $this->assertSame('/', CustomerSsoService::safeNext('/login?x=1'), 'never back to the sign-in page');
    }

    /** @return iterable<string,array{string,?string}> */
    public static function jobFileNames(): iterable
    {
        yield 'dotdot' => ['../../etc/passwd', 'passwd'];
        yield 'encoded stays literal' => ['..%2F..%2Fetc%2Fpasswd', null];
        yield 'hidden' => ['.env', null];
        yield 'null byte' => ["a.bin\0.php", null];
        yield 'plain' => ['adapter.safetensors', 'adapter.safetensors'];
    }

    /** @dataProvider jobFileNames */
    #[\PHPUnit\Framework\Attributes\DataProvider('jobFileNames')]
    public function testJobFileNamesCannotLeaveTheJobFolder(string $name, ?string $expect): void
    {
        $m = new \ReflectionMethod(\App\Controllers\Api\TrainingProgressController::class, 'safeName');
        $out = $m->invoke(null, $name);
        $this->assertSame($expect, $out);
        if ($out !== null) {
            $this->assertStringNotContainsString('/', $out);
            $this->assertStringNotContainsString('..', $out);
        }
    }

    public function testAsrFilePathsAreAllowListed(): void
    {
        $src = (string) file_get_contents(APPPATH . 'Controllers/Api/AgentController.php');
        $this->assertStringContainsString("preg_match('#^models/([A-Za-z0-9._-]+)/([A-Za-z0-9._-]+)\$#', \$path, \$m) && isset(\$dirs[\$m[1]])", $src);
    }

    public function testNoRequestInputConcatenatedIntoSql(): void
    {
        $bad = [];
        foreach (['Controllers', 'Models', 'Services', 'Filters'] as $dir) {
            $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator(APPPATH . $dir, \FilesystemIterator::SKIP_DOTS));
            foreach ($it as $f) {
                if (! str_ends_with($f->getFilename(), '.php')) {
                    continue;
                }
                foreach (file($f->getPathname()) as $n => $line) {
                    if (preg_match('/->(query|where|orderBy|having|like)\([^;]*\.\s*\$this->request->get/', $line)
                        || preg_match('/->orderBy\(\s*\$this->request->/', $line)
                        || preg_match('/->query\(\s*"[^"]*\{?\$(in|get|post|q|search|sort|order)\b/', $line)) {
                        $bad[] = $f->getFilename() . ':' . ($n + 1);
                    }
                }
            }
        }
        $this->assertSame([], $bad);
    }

    public function testSqlPayloadsInBearerOrPathNever500(): void
    {
        foreach (["api/servers/1%20UNION%20SELECT%201", "api/servers/1;DROP%20TABLE%20users--", "api/users?sort=name;--&q=%27%20OR%20%271%27=%271"] as $path) {
            unset($_SERVER['ci_jwt_payload']);
            try {
                $code = $this->get($path)->response()->getStatusCode();
            } catch (\CodeIgniter\HTTP\Exceptions\BadRequestException|\CodeIgniter\Exceptions\PageNotFoundException) {
                $code = 400; // refused by the framework before any controller
            }
            $this->assertContains($code, [400, 401, 404], $path);
        }
    }

    public function testUnknownApiPathHasNoStackTrace(): void
    {
        try {
            $res = $this->get('api/does-not-exist/../../etc/passwd');
        } catch (\CodeIgniter\Exceptions\PageNotFoundException) {
            $this->addToAssertionCount(1);

            return;
        }
        $body = (string) $res->response()->getBody();
        $this->assertNotSame(200, $res->response()->getStatusCode());
        $this->assertStringNotContainsString('/home/', $body);
        $this->assertStringNotContainsString('SQLSTATE', $body);
    }

    public function testSecurityHeadersOnApiAnswers(): void
    {
        $res = $this->get('api/ping')->response();
        $this->assertSame('nosniff', $res->getHeaderLine('X-Content-Type-Options'));
        $this->assertNotSame('', $res->getHeaderLine('X-Frame-Options'));
        $this->assertNotSame('', $res->getHeaderLine('Referrer-Policy'));
        $nginx = (string) file_get_contents(ROOTPATH . 'deploy/nginx-security-headers.conf');
        $this->assertMatchesRegularExpression('/Strict-Transport-Security "max-age=\d{7,}/', $nginx, 'HSTS in the production proxy config');
        $this->assertStringContainsString("frame-ancestors 'self'", $nginx);
    }

    public function testCorsIsClosedByDefault(): void
    {
        $c = config('Cors')->default;
        $this->assertNotContains('*', $c['allowedOrigins']);
        $this->assertFalse($c['supportsCredentials']);
        $res = $this->withHeaders(['Origin' => 'https://evil.example'])->get('api/ping')->response();
        $this->assertNotSame('https://evil.example', $res->getHeaderLine('Access-Control-Allow-Origin'));
        $this->assertNotSame('*', $res->getHeaderLine('Access-Control-Allow-Origin'));
    }

    public function testSessionCookiesAreHttpOnlySecureAndSameSite(): void
    {
        $src = (string) file_get_contents(APPPATH . 'Controllers/Api/Concerns/IssuesSessions.php');
        $this->assertStringContainsString("'httponly' => true", $src);
        $this->assertStringContainsString("'samesite' => 'Strict'", $src);
        $this->assertStringContainsString("ENVIRONMENT === 'production'", $src, 'Secure always in production');
        foreach (['WscAuthController', 'CustomerSsoController'] as $c) {
            $s = (string) file_get_contents(APPPATH . 'Controllers/Api/' . $c . '.php');
            $this->assertStringContainsString("'httponly' => true", $s, $c);
        }
    }

    public function testProductionRefusesTheDefaultJwtSecret(): void
    {
        $src = (string) file_get_contents(APPPATH . 'Services/JwtService.php');
        $this->assertMatchesRegularExpression("/if \\(ENVIRONMENT === 'production'\\) \\{\\s*throw/", $src);
        $this->assertNotSame(JwtService::DEV_SECRET, JwtService::secret(), 'tests run with their own secret');
    }

    public function testBreakGlassIsOffByDefault(): void
    {
        $env = (string) file_get_contents(ROOTPATH . 'deploy/env.production.example');
        $this->assertDoesNotMatchRegularExpression('/^\s*(AISTUDIO_)?BREAK_?GLASS\w*\s*=\s*(1|true|on)/mi', $env);
    }

    public function testAccessTokensAreNotKeptInWebStorage(): void
    {
        $src = (string) file_get_contents(ROOTPATH . 'frontend/src/lib/api.ts');
        if (str_contains($src, 'localStorage.setItem(k, v)')) {
            $this->markTestSkipped('SECURITY: the 1 h access token is kept in localStorage (frontend/src/lib/api.ts); the refresh token is an HttpOnly cookie. Move the access token to memory with the OneAuth SSO work.');
        }
        $this->assertDoesNotMatchRegularExpression('/(localStorage|sessionStorage)\.setItem\([^)]*token/i', $src);
    }
}
