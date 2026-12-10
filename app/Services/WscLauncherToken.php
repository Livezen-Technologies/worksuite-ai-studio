<?php

namespace App\Services;

/**
 * The signed-in person's WorkSuite (OneAuth) resource access token, held server-side only (BFF): kept in the
 * application cache under the AI Studio user id until the token's own exp, removed on sign-out. It is never sent
 * to the browser; the launcher route forwards it to Cloud Admin `/api/v1/me/apps`.
 */
final class WscLauncherToken
{
    private static function key(int $userId): string { return 'wsc_at_' . $userId; }

    /** @param array{token: string, exp: int}|null $at */
    public static function put(int $userId, ?array $at): void
    {
        if ($userId <= 0 || $at === null || ($at['token'] ?? '') === '') return;
        $ttl = (int) $at['exp'] - time() - 30;
        if ($ttl > 0) cache()->save(self::key($userId), $at['token'], $ttl);
    }

    public static function get(int $userId): ?string
    {
        $t = $userId > 0 ? cache()->get(self::key($userId)) : null;
        return is_string($t) && $t !== '' ? $t : null;
    }

    public static function forget(int $userId): void
    {
        if ($userId > 0) cache()->delete(self::key($userId));
    }
}
