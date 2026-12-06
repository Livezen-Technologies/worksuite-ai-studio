<?php

namespace App\Filters;

use CodeIgniter\Filters\FilterInterface;
use CodeIgniter\HTTP\RequestInterface;
use CodeIgniter\HTTP\ResponseInterface;
use App\Models\UserModel;
use App\Services\JwtService;
use App\Services\WscAccountSync;

/**
 * JwtAuthFilter — validates the access token on protected admin/dashboard routes: a Bearer header (API
 * clients), else the web app's HttpOnly `aistudio_access` cookie. A write carried by the cookie alone must
 * also send `X-AIStudio-Web: 1`, a header a cross-site form cannot send (CSRF). On success the decoded payload is stashed in $_SERVER['ci_jwt_payload']
 * for downstream controllers (read via BaseApiController::jwtPayload()).
 *
 * Optional role gating via filter arguments, e.g. `['filter' => 'jwt:admin']`
 * or `jwt:admin,developer`. `super_admin` always passes.
 */
class JwtAuthFilter implements FilterInterface
{
    public function before(RequestInterface $request, $arguments = null)
    {
        $response = service('response');
        $header   = $request->getHeaderLine('Authorization');
        $token    = str_starts_with($header, 'Bearer ') ? substr($header, 7) : '';
        if ($token === '' && $request instanceof \CodeIgniter\HTTP\IncomingRequest) {
            $token = (string) ($request->getCookie(\App\Controllers\Api\AuthController::ACCESS_COOKIE) ?? '');
            if ($token !== '' && ! in_array(strtoupper($request->getMethod()), ['GET', 'HEAD', 'OPTIONS'], true)
                && $request->getHeaderLine(\App\Controllers\Api\AuthController::WEB_HEADER) !== '1') {
                return $this->deny($response, 'Forbidden: missing the X-AIStudio-Web header', 403);
            }
        }

        if ($token === '') {
            return $this->deny($response, 'Unauthorized: no token provided', 401);
        }

        $payload = (new JwtService())->decode($token);
        if (! $payload || ($payload['type'] ?? '') !== 'access') {
            return $this->deny($response, 'Unauthorized: invalid or expired token', 401);
        }

        // The token is only a claim: re-check the account so a disabled user, a signed-out
        // session or a changed password takes effect at once, and use the role the user has now.
        $state = (new UserModel())->authState((int) ($payload['sub'] ?? 0));
        if (! $state || ($state['status'] ?? '') !== 'active'
            || (int) ($state['token_version'] ?? 0) !== (int) ($payload['tv'] ?? 0)) {
            return $this->deny($response, 'Unauthorized: session revoked', 401);
        }
        // A WorkSuite Cloud session signed out there (back-channel logout); only `wsc` tokens are checked.
        if (! empty($payload['wsc']) && (new WscAccountSync())->sessionEnded($payload)) {
            return $this->deny($response, 'Unauthorized: session revoked', 401);
        }
        $payload['role'] = $state['role'] ?? 'viewer';

        // Coarse role gating. super_admin bypasses all role checks.
        if (! empty($arguments)) {
            $role = $payload['role'] ?? '';
            if ($role !== 'super_admin' && ! in_array($role, $arguments, true)) {
                return $this->deny($response, 'Forbidden: insufficient role', 403);
            }
        }

        $_SERVER['ci_jwt_payload'] = $payload;
    }

    public function after(RequestInterface $request, ResponseInterface $response, $arguments = null)
    {
    }

    private function deny(ResponseInterface $response, string $message, int $code)
    {
        return $response
            ->setStatusCode($code)
            ->setJSON(['status' => 'error', 'message' => $message, 'data' => null]);
    }
}
