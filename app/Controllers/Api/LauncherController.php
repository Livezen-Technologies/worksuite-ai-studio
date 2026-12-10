<?php

namespace App\Controllers\Api;

use App\Services\WscLauncherToken;
use App\Services\WscOidcService;

/**
 * GET /api/launcher/apps: the 9-dot launcher's tiles, only from Cloud Admin (no hard-coded tiles).
 *
 * The person's WorkSuite resource access token (RFC 9068 at+jwt, kept server-side at sign-in) is forwarded to
 * `{WSC_ACCOUNT_URL}/api/v1/me/apps`; its `{ audience, mine, available }` (or `{ apps }`) answer is mapped to the
 * shell's feed `{ apps: [{ id, name, url, icon?, group }] }`. No token (password or break-glass session, or
 * expired) or any error: 503 `{ apps: [], error: "WorkSuite apps unavailable" }` and the shell shows only AI Studio.
 */
class LauncherController extends BaseApiController
{
    /** @var callable|null tests swap the HTTP client: fn(string $method, string $url, array $form, array $headers): array{int, string} */
    public static $http = null;

    public function apps()
    {
        $token = WscLauncherToken::get($this->userId());
        $base  = rtrim((string) env('WSC_ACCOUNT_URL', 'https://account.worksuitecloud.com'), '/');
        if ($token !== null && str_starts_with($base, 'https://')) {
            try {
                [$status, $body] = (self::$http ?? [WscOidcService::class, 'curl'])('GET', $base . '/api/v1/me/apps', [], [
                    'Authorization: Bearer ' . $token,
                    'Accept: application/json',
                ]);
                $data = $status === 200 ? json_decode((string) $body, true) : null;
                if (is_array($data)) {
                    return $this->response->setHeader('Cache-Control', 'private, no-store')->setJSON(self::toFeed($data));
                }
                log_message('warning', 'me/apps answered {status}; the launcher shows WorkSuite apps unavailable', ['status' => $status]);
            } catch (\Throwable $e) {
                log_message('warning', 'me/apps unreachable; the launcher shows WorkSuite apps unavailable: {m}', ['m' => $e->getMessage()]);
            }
        }
        return $this->response->setStatusCode(503)->setHeader('Cache-Control', 'no-store')
            ->setJSON(['apps' => [], 'error' => 'WorkSuite apps unavailable', 'reason' => $token === null ? 'no_session_token' : 'account_unavailable']);
    }

    /**
     * @param array<string, mixed> $feed
     * @return array{apps: list<array<string, string>>}
     */
    public static function toFeed(array $feed): array
    {
        $lists = isset($feed['apps']) ? ['apps' => [null]] : ['mine' => ['Your apps'], 'available' => ['More WorkSuite apps']];
        $apps = [];
        $seen = [];
        foreach ($lists as $key => [$group]) {
            foreach (is_array($feed[$key] ?? null) ? $feed[$key] : [] as $row) {
                if (! is_array($row)) continue;
                $id  = $row['id'] ?? null;
                $url = $row['url'] ?? null;
                if (! is_string($id) || $id === '' || isset($seen[$id]) || ! is_string($row['name'] ?? null) || ! is_string($url) || ! str_starts_with($url, 'https://')) continue;
                $seen[$id] = true;
                $g = $group ?? (is_string($row['group'] ?? null) ? $row['group'] : null);
                $apps[] = array_filter([
                    'id'    => $id,
                    'name'  => $row['name'],
                    'url'   => $url,
                    'icon'  => is_string($row['icon'] ?? null) && str_starts_with($row['icon'], 'https://') ? $row['icon'] : null,
                    'group' => $g,
                ], static fn ($v) => $v !== null);
            }
        }
        return ['apps' => $apps];
    }
}
