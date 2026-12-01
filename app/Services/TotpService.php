<?php

namespace App\Services;

/**
 * TotpService — RFC 6238 time-based one-time passwords (SHA-1, 6 digits, 30 s), the format every
 * authenticator app speaks, plus one-time recovery codes. No external deps.
 *
 * Secrets are stored AES-256-GCM encrypted with a key derived from JWT_SECRET; recovery codes are
 * stored as SHA-256 hashes and burned on use.
 */
class TotpService
{
    private const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    /** The issuer authenticator apps show above the account ("WorkSuite (you@example.com)"). */
    public const ISSUER = 'WorkSuite';

    /** How long a pending set-up (secret shown, not yet confirmed) lives, in seconds. */
    public const SETUP_TTL = 900;

    /** Codes accepted either side of now, in 30 s steps (RFC 6238 §5.2 resynchronisation window). */
    public const WINDOW = 1;

    public function generateSecret(): string
    {
        $bytes = random_bytes(20);
        $bits  = '';
        foreach (str_split($bytes) as $c) {
            $bits .= str_pad(decbin(ord($c)), 8, '0', STR_PAD_LEFT);
        }
        $out = '';
        foreach (str_split($bits, 5) as $chunk) {
            $out .= self::ALPHABET[bindec(str_pad($chunk, 5, '0'))];
        }
        return $out;
    }

    /** otpauth:// URI for authenticator apps (what the set-up QR code encodes). */
    public function uri(string $secret, string $account, string $issuer = self::ISSUER): string
    {
        return 'otpauth://totp/' . rawurlencode($issuer . ':' . $account)
            . '?secret=' . $secret . '&issuer=' . rawurlencode($issuer) . '&algorithm=SHA1&digits=6&period=30';
    }

    /**
     * The 30 s step $code matches (current or one either side, for clock drift), or null. Steps at or
     * before $lastStep are refused so a code cannot be replayed.
     */
    public function verify(string $secret, string $code, ?int $lastStep = null): ?int
    {
        $code = preg_replace('/\s+/', '', $code);
        if (! preg_match('/^\d{6}$/', $code)) {
            return null;
        }
        $now = intdiv(time(), 30);
        for ($step = $now - self::WINDOW; $step <= $now + self::WINDOW; $step++) {
            if (($lastStep === null || $step > $lastStep) && hash_equals($this->at($secret, $step), $code)) {
                return $step;
            }
        }
        return null;
    }

    private function at(string $secret, int $step): string
    {
        $hash   = hash_hmac('sha1', pack('J', $step), $this->base32Decode($secret), true);
        $offset = ord($hash[19]) & 0x0f;
        $num    = unpack('N', substr($hash, $offset, 4))[1] & 0x7fffffff;
        return str_pad((string) ($num % 1000000), 6, '0', STR_PAD_LEFT);
    }

    private function base32Decode(string $s): string
    {
        $bits = '';
        foreach (str_split(strtoupper(rtrim($s, '='))) as $c) {
            $v = strpos(self::ALPHABET, $c);
            if ($v !== false) {
                $bits .= str_pad(decbin($v), 5, '0', STR_PAD_LEFT);
            }
        }
        $out = '';
        foreach (str_split($bits, 8) as $byte) {
            if (strlen($byte) === 8) {
                $out .= chr(bindec($byte));
            }
        }
        return $out;
    }

    /**
     * Start (or restart) adding an authenticator for $userId: a new secret, and a setup token that carries it
     * encrypted (never in the clear) with a nonce. Only the newest nonce per user is honoured, so starting again
     * kills every earlier pending secret at once, including one somebody saw or photographed.
     *
     * @return array{secret: string, uri: string, setup_token: string, expires_in: int, period: int, server_time: int}
     */
    public function beginSetup(int $userId, string $email): array
    {
        $secret = $this->generateSecret();
        $nonce  = bin2hex(random_bytes(16));
        cache()->save(self::pendingKey($userId), $nonce, self::SETUP_TTL);
        return [
            'secret'      => $secret,
            'uri'         => $this->uri($secret, $email),
            'setup_token' => (new JwtService())->generateStepToken('totp_setup', ['sub' => $userId, 'n' => $nonce, 'sx' => $this->encrypt($secret)], self::SETUP_TTL),
            'expires_in'  => self::SETUP_TTL,
            'period'      => 30,
            'server_time' => time(),
        ];
    }

    /**
     * The pending secret behind a decoded `totp_setup` token for $userId, or null when the token is for someone
     * else, was replaced by a newer set-up ("Start over"), was already used, or predates the nonce (1.46.0 and
     * earlier carried the secret in the clear and are refused: the person just starts again).
     */
    public function pendingSecret(?array $setup, int $userId): ?string
    {
        if (! $setup || (int) ($setup['sub'] ?? 0) !== $userId || ! is_string($setup['n'] ?? null)) {
            return null;
        }
        $current = cache()->get(self::pendingKey($userId));
        if (! is_string($current) || ! hash_equals($current, $setup['n'])) {
            return null;
        }
        return $this->decrypt(is_string($setup['sx'] ?? null) ? $setup['sx'] : null);
    }

    /** Burn the pending set-up once it is confirmed, so its token cannot be replayed. */
    public function endSetup(int $userId): void
    {
        cache()->delete(self::pendingKey($userId));
    }

    private static function pendingKey(int $userId): string
    {
        return 'totp-setup-' . $userId;
    }

    public function encrypt(string $plain): string
    {
        $iv  = random_bytes(12);
        $ct  = openssl_encrypt($plain, 'aes-256-gcm', $this->key(), OPENSSL_RAW_DATA, $iv, $tag);
        return base64_encode($iv . $tag . $ct);
    }

    public function decrypt(?string $stored): ?string
    {
        $raw = $stored ? base64_decode($stored, true) : false;
        if ($raw === false || strlen($raw) < 29) {
            return null;
        }
        $plain = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', $this->key(), OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16));
        return $plain === false ? null : $plain;
    }

    private function key(): string
    {
        return hash('sha256', 'totp|' . JwtService::secret(), true);
    }

    /**
     * Turn TOTP on for a user (after they confirmed a code at $step); returns fresh recovery codes, or null when
     * it is already on. The update only lands while it is off, so two confirms racing with one setup token (or a
     * replayed one) turn it on once and hand out one set of recovery codes. Replacing an authenticator that is
     * on goes through "Turn off" (password) first. The confirmed step is recorded, so the set-up code cannot
     * be used again to sign in.
     */
    public function enable(int $userId, string $secret, int $step): ?array
    {
        $db = \Config\Database::connect();
        $db->table('users')->where('id', $userId)->where('totp_enabled_at', null)->update([
            'totp_secret'     => $this->encrypt($secret),
            'totp_enabled_at' => date('Y-m-d H:i:s'),
            'totp_last_step'  => $step,
        ]);
        $this->endSetup($userId);
        if ($db->affectedRows() < 1) {
            return null;
        }
        return $this->newRecoveryCodes($userId);
    }

    public function disable(int $userId): void
    {
        $db = \Config\Database::connect();
        $db->table('users')->where('id', $userId)->update(['totp_secret' => null, 'totp_enabled_at' => null, 'totp_last_step' => null]);
        $db->table('user_recovery_codes')->where('user_id', $userId)->delete();
    }

    /**
     * Check a second-factor code for $user (a users row): a TOTP code, or else a recovery code.
     * Records the TOTP step so the same code cannot be used twice.
     */
    public function check(array $user, string $code): bool
    {
        $secret = $this->decrypt($user['totp_secret'] ?? null);
        if ($secret !== null) {
            $last = isset($user['totp_last_step']) ? (int) $user['totp_last_step'] : null;
            $step = $this->verify($secret, $code, $last);
            if ($step !== null) {
                // Claim the step atomically: two concurrent requests with the same code cannot both win.
                $db = \Config\Database::connect();
                $db->query('UPDATE ' . $db->prefixTable('users') . ' SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)',
                    [$step, (int) $user['id'], $step]);
                if ($db->affectedRows() > 0) return true;
                return false; // replay: this (or a later) step was already used
            }
        }
        return $this->useRecoveryCode((int) $user['id'], $code);
    }

    /** Replace a user's recovery codes with 10 fresh ones; returns the plain codes (shown once). */
    public function newRecoveryCodes(int $userId): array
    {
        $db    = \Config\Database::connect();
        $codes = [];
        $rows  = [];
        for ($i = 0; $i < 10; $i++) {
            $c       = strtolower(bin2hex(random_bytes(5)));
            $codes[] = substr($c, 0, 5) . '-' . substr($c, 5);
            $rows[]  = ['user_id' => $userId, 'code_hash' => hash('sha256', $c), 'created_at' => date('Y-m-d H:i:s')];
        }
        $db->table('user_recovery_codes')->where('user_id', $userId)->delete();
        $db->table('user_recovery_codes')->insertBatch($rows);
        return $codes;
    }

    /** Burn a recovery code. Accepts it with or without the dash, any case. */
    public function useRecoveryCode(int $userId, string $code): bool
    {
        $norm = strtolower(preg_replace('/[^a-z0-9]/i', '', $code));
        if (strlen($norm) !== 10) {
            return false;
        }
        $db  = \Config\Database::connect();
        $row = $db->table('user_recovery_codes')
            ->where('user_id', $userId)->where('code_hash', hash('sha256', $norm))->where('used_at', null)
            ->get()->getRowArray();
        if (! $row) {
            return false;
        }
        $db->table('user_recovery_codes')->where('id', $row['id'])->where('used_at', null)->update(['used_at' => date('Y-m-d H:i:s')]);
        return $db->affectedRows() > 0;
    }

    public function remainingRecoveryCodes(int $userId): int
    {
        return \Config\Database::connect()->table('user_recovery_codes')
            ->where('user_id', $userId)->where('used_at', null)->countAllResults();
    }
}
