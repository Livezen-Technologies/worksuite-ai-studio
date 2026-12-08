<?php

namespace Tests\Security;

use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * AUTHZ: walks the real route table. Every `api/` route carries the `jwt`
 * (staff/customer session) or `apikey` (gateway) filter unless it is on the
 * explicit PUBLIC allow-list below; then every protected route is called
 * with no credentials and with forged ones and must answer 401.
 *
 * @internal
 */
final class RouteAuthWalkTest extends CIUnitTestCase
{
    use FeatureTestTrait;

    protected function tearDown(): void
    {
        // loadRoutes() on the shared collection must not leak into later dispatching tests.
        \Config\Services::reset(true);
        parent::tearDown();
    }

    /** Public by design; each one checks its own credential (see INTRODUCTION.md "Security tests"). */
    private const PUBLIC = [
        'api/ping'                                   => 'health probe',
        'api/nodes/enrol'                            => 'one-time enrolment token in the body',
        'api/training/([0-9]+)/progress'             => 'job report token',
        'api/training/([0-9]+)/files/([^/]+)'        => 'job report token',
        'api/training/([0-9]+)/output/([^/]+)'       => 'job report token',
        'api/agent/heartbeat'                        => 'agent token',
        'api/agent/asr/manifest'                     => 'agent token',
        'api/agent/asr/file'                         => 'agent token',
        'api/auth/login'                             => 'password sign-in (rate limited)',
        'api/auth/refresh'                           => 'HttpOnly refresh cookie',
        'api/auth/mfa'                               => 'signed MFA step token',
        'api/auth/mfa/setup'                         => 'signed MFA step token',
        'api/auth/mfa/setup/confirm'                 => 'signed MFA step token',
        'api/auth/passkey/options'                   => 'WebAuthn',
        'api/auth/passkey'                           => 'WebAuthn',
        'api/v1/oauth/token'                         => 'client_credentials (key + secret)',
    ];

    /** The OneAuth (WorkSuite ID) staff and customer flows. */
    private const PUBLIC_PREFIX = 'api/auth/wsc/';

    /** @return list<array{0:string,1:string,2:list<string>}> */
    private function table(): array
    {
        $rc = service('routes');
        $rc->loadRoutes();
        $out = [];
        foreach (['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as $verb) {
            foreach (array_keys($rc->getRoutes($verb)) as $from) {
                $out[] = [$verb, (string) $from, array_values((array) ($rc->getRoutesOptions($from, $verb)['filter'] ?? []))];
            }
        }

        return $out;
    }

    private static function guarded(array $filters): bool
    {
        foreach ($filters as $f) {
            if ($f === 'apikey' || $f === 'jwt' || str_starts_with((string) $f, 'jwt:')) {
                return true;
            }
        }

        return false;
    }

    private static function concrete(string $from): string
    {
        return preg_replace(['#\(\[0-9\]\+\)#', '#\(\[\^/\]\+\)#', '#\(\.\*\)#', '#\([^)]*\)#'], ['1', 'x', 'x', 'x'], $from);
    }

    public function testRouteTableLoaded(): void
    {
        $this->assertGreaterThan(150, count($this->table()));
    }

    public function testEveryApiRouteIsGuardedUnlessPublic(): void
    {
        $bad = [];
        foreach ($this->table() as [$verb, $from, $filters]) {
            if (! str_starts_with($from, 'api/') || isset(self::PUBLIC[$from]) || str_starts_with($from, self::PUBLIC_PREFIX)) {
                continue;
            }
            if (! self::guarded($filters)) {
                $bad[] = "{$verb} {$from}";
            }
        }
        $this->assertSame([], $bad, 'API routes with neither jwt nor apikey filter');
    }

    public function testThePublicListHasNoStaleEntries(): void
    {
        $froms = array_column($this->table(), 1);
        foreach (array_keys(self::PUBLIC) as $p) {
            $this->assertContains($p, $froms, "public allow-list entry {$p} no longer exists");
        }
    }

    /** @return list<array{string,string}> */
    private function guardedRoutes(): array
    {
        $out = [];
        foreach ($this->table() as [$verb, $from, $filters]) {
            if (str_starts_with($from, 'api/') && self::guarded($filters)) {
                $out[] = [$verb, self::concrete($from)];
            }
        }

        return $out;
    }

    private function hit(string $verb, string $path, array $headers = [])
    {
        unset($_SERVER['ci_jwt_payload']);
        $req = $headers === [] ? $this : $this->withHeaders($headers);

        return $req->call(strtolower($verb), $path);
    }

    public function testEveryGuardedRouteAnswers401WithoutCredentials(): void
    {
        // Each guarded route's real filter list, run in-process with no credentials (the forged-token test
        // below dispatches through the whole app).
        $aliases = config('Filters')->aliases;
        $bad     = [];
        $n       = 0;
        foreach ($this->table() as [$verb, $from, $filters]) {
            if (! str_starts_with($from, 'api/') || ! self::guarded($filters)) {
                continue;
            }
            $n++;
            foreach ($filters as $f) {
                [$name, $args] = array_pad(explode(':', (string) $f, 2), 2, null);
                if (! in_array($name, ['jwt', 'apikey'], true)) {
                    continue;
                }
                unset($_SERVER['ci_jwt_payload']);
                $app = config('App');
                $req = new \CodeIgniter\HTTP\IncomingRequest($app, new \CodeIgniter\HTTP\SiteURI($app, self::concrete($from)), null, new \CodeIgniter\HTTP\UserAgent());
                $req->setMethod($verb);
                $class = $aliases[$name];
                $res   = (new $class())->before($req, $args === null ? null : explode(',', $args));
                $code  = $res instanceof \CodeIgniter\HTTP\ResponseInterface ? $res->getStatusCode() : 200;
                if ($code !== 401) {
                    $bad[] = "{$verb} {$from} -> {$code}";
                }
            }
        }
        $this->assertGreaterThan(100, $n);
        $this->assertSame([], $bad);
    }

    /** @return iterable<string,array{string}> */
    public static function forged(): iterable
    {
        $b = static fn (string $s): string => rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
        $claims = $b((string) json_encode(['sub' => 1, 'role' => 'super_admin', 'type' => 'access', 'tv' => 0, 'exp' => time() + 3600]));
        yield 'alg none' => ['Bearer ' . $b('{"alg":"none","typ":"JWT"}') . '.' . $claims . '.'];
        yield 'wrong secret' => ['Bearer ' . $b('{"alg":"HS256","typ":"JWT"}') . '.' . $claims . '.' . $b(hash_hmac('sha256', 'x', 'guess', true))];
        yield 'dev default secret' => ['Bearer ' . ($h = $b('{"alg":"HS256","typ":"JWT"}')) . '.' . $claims . '.' . $b(hash_hmac('sha256', $h . '.' . $claims, \App\Services\JwtService::DEV_SECRET, true))];
        yield 'garbage' => ['Bearer abc.def'];
        yield 'basic' => ['Basic YWRtaW46YWRtaW4='];
        yield 'sql' => ["Bearer ' OR '1'='1"];
    }

    /** @dataProvider forged */
    #[\PHPUnit\Framework\Attributes\DataProvider('forged')]
    public function testForgedTokensAre401OnStaffRoutes(string $auth): void
    {
        foreach ([['GET', 'api/auth/profile'], ['GET', 'api/users'], ['GET', 'api/servers'], ['DELETE', 'api/servers/1'], ['GET', 'api/account/security']] as [$verb, $path]) {
            $res = $this->hit($verb, $path, ['Authorization' => $auth]);
            $this->assertSame(401, $res->response()->getStatusCode(), "{$verb} {$path}");
            $body = (string) $res->response()->getBody();
            $this->assertStringNotContainsString('#0 ', $body, 'no stack trace');
            $this->assertStringNotContainsString('SQLSTATE', $body);
        }
    }

    public function testPublicCredentialRoutesCheckTheirTokenFirst(): void
    {
        $src = [
            'TrainingProgressController' => ['progress', 'file', 'output'],
            'AgentController'            => ['heartbeat', 'asrManifest', 'asrFile'],
        ];
        foreach ($src as $class => $methods) {
            $code = (string) file_get_contents(APPPATH . 'Controllers/Api/' . $class . '.php');
            foreach ($methods as $m) {
                $this->assertMatchesRegularExpression('/function ' . $m . '\(.*?\)\s*\{.{0,200}?(jobForToken|agentServer)\(.{0,80}?401/s', $code, "{$class}::{$m} checks its token before doing anything");
            }
        }
    }
}
