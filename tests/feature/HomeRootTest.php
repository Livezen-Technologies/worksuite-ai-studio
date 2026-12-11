<?php

namespace Tests\Feature;

use App\Controllers\Home;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * The site root is the product's landing page (the React app in public/app/), never CodeIgniter's welcome page,
 * even when nginx sends / and /assets/ to index.php (worksuitecloud.cc dev, 2026-12-12).
 */
final class HomeRootTest extends CIUnitTestCase
{
    use FeatureTestTrait;

    public function testRootServesTheReactApp(): void
    {
        $result = $this->get('/');
        $result->assertStatus(200);
        $result->assertSee('<title>WorkSuite AI Studio</title>');
        $result->assertDontSee('CodeIgniter');
        $this->assertStringStartsWith('text/html', $result->response()->getHeaderLine('Content-Type'));
    }

    public function testTheAppsBuildFilesAreServedFromTheRoot(): void
    {
        preg_match('#src="/assets/([^"]+\.js)"#', (string) file_get_contents(FCPATH . 'app/index.html'), $m);
        $this->assertNotEmpty($m, 'index.html loads a script from /assets/');
        $result = $this->get('/assets/' . $m[1]);
        $result->assertStatus(200);
        $this->assertStringStartsWith('text/javascript', $result->response()->getHeaderLine('Content-Type'));
    }

    public function testUnknownOrUnsafeAssetNamesAre404(): void
    {
        $this->get('/assets/no-such-file.js')->assertStatus(404);
        $this->get('/assets/.htaccess')->assertStatus(404);
    }

    public function testRootRedirectsToAppWhenTheAppIsNotBuilt(): void
    {
        $home = new Home();
        $home->appDir = sys_get_temp_dir() . '/aistudio-no-app-' . bin2hex(random_bytes(4));
        $home->initController(service('request'), service('response'), service('logger'));
        $response = $home->index();
        $this->assertSame(302, $response->getStatusCode());
        $this->assertStringEndsWith('/app/', $response->getHeaderLine('Location'));
    }
}
