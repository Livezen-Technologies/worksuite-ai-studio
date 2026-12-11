<?php

namespace App\Controllers;

use CodeIgniter\HTTP\ResponseInterface;

/**
 * The site root. The product's landing page is the React app built into public/app/ (docs/architecture.md:
 * "served from /"). deploy/nginx-ollamahub.conf serves public/app/index.html at / and /assets/ from
 * public/app/assets/ without reaching PHP; this controller does the same when a server's nginx sends those
 * requests to index.php instead, so / never shows the framework's welcome page.
 */
class Home extends BaseController
{
    /** Built React app; a property so tests can point it at a fixture. */
    public string $appDir = FCPATH . 'app';

    public function index(): ResponseInterface
    {
        $index = $this->appDir . '/index.html';
        if (! is_file($index)) {
            // Not built here: send people to /app/ rather than a framework page.
            return redirect()->to('/app/');
        }

        return $this->response
            ->setHeader('Cache-Control', 'no-cache')
            ->setContentType('text/html', 'UTF-8')
            ->setBody((string) file_get_contents($index));
    }

    /** The app's hashed build files (/assets/<name>), which index.html loads from the root. */
    public function asset(string $name): ResponseInterface
    {
        $file = $this->appDir . '/assets/' . $name;
        if (! preg_match('/\A[A-Za-z0-9][A-Za-z0-9._-]*\z/', $name) || ! is_file($file)) {
            return $this->response->setStatusCode(404);
        }
        $types = ['js' => 'text/javascript', 'css' => 'text/css', 'svg' => 'image/svg+xml', 'png' => 'image/png',
            'woff2' => 'font/woff2', 'woff' => 'font/woff', 'json' => 'application/json', 'wasm' => 'application/wasm',
            'webp' => 'image/webp', 'jpg' => 'image/jpeg', 'ico' => 'image/x-icon', 'map' => 'application/json'];
        $type = $types[strtolower(pathinfo($name, PATHINFO_EXTENSION))] ?? 'application/octet-stream';

        return $this->response
            ->setHeader('Cache-Control', 'public, max-age=31536000, immutable')
            ->setHeader('X-Content-Type-Options', 'nosniff')
            ->setContentType($type)
            ->setBody((string) file_get_contents($file));
    }
}
