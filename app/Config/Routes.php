<?php

use CodeIgniter\Router\RouteCollection;

/** @var RouteCollection $routes */

$routes->get('/', 'Home::index');
// The React app's build files, for servers whose nginx does not serve public/app/assets/ itself.
$routes->get('assets/(:segment)', 'Home::asset/$1');

// Lightweight unauthenticated health probe for the control plane itself.
$routes->get('api/ping', 'Api\HealthController::ping');

// Node enrolment by the aistudio-node tool; the one-time token in the body is the credential.
$routes->post('api/nodes/enrol', 'Api\NodesController::enrol');

// Training runners report progress with the job's report token.
$routes->post('api/training/(:num)/progress', 'Api\TrainingProgressController::progress/$1');
$routes->get('api/training/(:num)/files/(:segment)', 'Api\TrainingProgressController::file/$1/$2');
$routes->put('api/training/(:num)/output/(:segment)', 'Api\TrainingProgressController::output/$1/$2');
// Node training agents poll for work with their agent token.
$routes->post('api/agent/heartbeat', 'Api\AgentController::heartbeat');
$routes->get('api/agent/asr/manifest', 'Api\AgentController::asrManifest');
$routes->get('api/agent/asr/file', 'Api\AgentController::asrFile');

/*
 * Auth (guest entry points + token-protected profile/logout).
 */
$routes->group('api/auth', ['namespace' => 'App\Controllers\Api'], static function ($routes) {
    $routes->post('login', 'AuthController::login');
    $routes->post('refresh', 'AuthController::refresh');
    $routes->get('profile', 'AuthController::profile', ['filter' => 'jwt']);
    $routes->post('logout', 'AuthController::logout', ['filter' => 'jwt']);
    $routes->post('mfa', 'AuthController::mfa');
    $routes->post('mfa/setup', 'AuthController::mfaSetup');
    $routes->post('mfa/setup/confirm', 'AuthController::mfaSetupConfirm');
    $routes->post('passkey/options', 'AuthController::passkeyOptions');
    $routes->post('passkey', 'AuthController::passkey');
    // Sign in with WorkSuite Cloud (staff SSO; off unless WSC_OIDC_* are set; WSC_SSO_POLICY shapes it).
    $routes->get('wsc/config', 'WscAuthController::config');
    $routes->get('wsc/start', 'WscAuthController::start');
    $routes->get('wsc/callback', 'WscAuthController::callback');
    $routes->post('wsc/provision', 'WscAuthController::provision');
    $routes->post('wsc/backchannel-logout', 'WscAuthController::backchannelLogout');
    // SSO Phase C: customers continue with WorkSuite ID (off unless WSC_CUSTOMER_OIDC_* are set and
    // AISTUDIO_ONEAUTH_CUSTOMERS is not local; the back-channel logout works whenever the client is set).
    $routes->get('wsc/customer/config', 'CustomerSsoController::config');
    $routes->get('wsc/customer/start', 'CustomerSsoController::start');
    $routes->get('wsc/customer/callback', 'CustomerSsoController::callback');
    $routes->get('wsc/customer/link', 'CustomerSsoController::linkInfo');
    $routes->post('wsc/customer/link/password', 'CustomerSsoController::linkPassword');
    $routes->post('wsc/customer/link/email', 'CustomerSsoController::linkEmail');
    $routes->get('wsc/customer/link/confirm', 'CustomerSsoController::linkConfirm');
    $routes->post('wsc/customer/backchannel-logout', 'CustomerSsoController::backchannelLogout');
});

/*
 * The signed-in user's own passkeys and two-factor settings (Account -> Security).
 */
$routes->group('api/account/security', ['namespace' => 'App\Controllers\Api', 'filter' => 'jwt'], static function ($routes) {
    $routes->get('/', 'SecurityController::index');
    $routes->post('totp/setup', 'SecurityController::totpSetup');
    $routes->post('totp/enable', 'SecurityController::totpEnable');
    $routes->post('totp/disable', 'SecurityController::totpDisable');
    $routes->post('recovery-codes', 'SecurityController::recoveryCodes');
    $routes->post('password', 'SecurityController::changePassword');
    $routes->post('passkeys/options', 'SecurityController::passkeyOptions');
    $routes->post('passkeys', 'SecurityController::passkeyCreate');
    $routes->put('passkeys/(:num)', 'SecurityController::passkeyRename/$1');
    $routes->delete('passkeys/(:num)', 'SecurityController::passkeyDelete/$1');
});

/*
 * Admin / dashboard API — all routes require a valid Bearer access token.
 * Finer-grained permission checks happen inside controllers; the filter does
 * coarse role gating where a route group is admin-only (jwt:admin).
 * Module route groups are appended here as each phase lands.
 */
$routes->group('api', ['namespace' => 'App\Controllers\Api', 'filter' => 'jwt'], static function ($routes) {
    // --- WorkSuite launcher: tiles from Cloud Admin /api/v1/me/apps with the person's at+jwt (server-side) ---
    $routes->get('launcher/apps', 'LauncherController::apps');
    // --- Server Manager (Phase 2) ---
    $routes->get('servers', 'ServersController::index');
    $routes->post('servers', 'ServersController::create');
    $routes->post('servers/enrolments', 'NodesController::issue');
    $routes->get('servers/summary', 'ServersController::summary');
    $routes->get('servers/(:num)', 'ServersController::show/$1');
    $routes->get('servers/(:num)/usage', 'ServersController::usage/$1');
    $routes->get('servers/(:num)/metrics', 'ServersController::metrics/$1');
    $routes->put('servers/(:num)', 'ServersController::update/$1');
    $routes->delete('servers/(:num)', 'ServersController::delete/$1');
    $routes->post('servers/(:num)/health', 'ServersController::health/$1');
    $routes->post('servers/(:num)/disable', 'ServersController::disable/$1');
    $routes->post('servers/(:num)/enable', 'ServersController::enable/$1');
    $routes->get('servers/(:num)/models', 'ServersController::models/$1');
    $routes->post('servers/(:num)/(restart|shutdown|update)', 'ServersController::control/$1/$2');

    // --- Model Manager (Phase 3) ---
    $routes->get('models', 'ModelsController::index');
    $routes->post('models/sync', 'ModelsController::sync');
    $routes->post('models/pull', 'ModelsController::pull');
    $routes->delete('models/(:num)', 'ModelsController::delete/$1');
    $routes->post('models/(:num)/load', 'ModelsController::load/$1');
    $routes->post('models/(:num)/unload', 'ModelsController::unload/$1');
    $routes->post('models/(:num)/default', 'ModelsController::setDefault/$1');
    $routes->get('models/(:num)/config', 'ModelsController::getConfig/$1');
    $routes->put('models/(:num)/config', 'ModelsController::saveConfig/$1');
    // AI Model Registry (v1.31)
    $routes->get('registry', 'ModelRegistryController::index');
    $routes->get('registry/meta', 'ModelRegistryController::meta');
    $routes->get('registry/defaults', 'ModelRegistryController::defaults');
    $routes->get('registry/catalogue', 'ModelRegistryController::catalogue');
    $routes->post('registry/catalogue', 'ModelRegistryController::addFromCatalogue');
    $routes->get('registry/hub', 'ModelRegistryController::hub');
    $routes->post('registry/hub', 'ModelRegistryController::addFromHub');
    $routes->put('registry/defaults', 'ModelRegistryController::saveDefaults');
    $routes->post('registry', 'ModelRegistryController::create');
    $routes->post('registry/discover', 'ModelRegistryController::discover');
    $routes->put('registry/(:num)', 'ModelRegistryController::update/$1');
    $routes->delete('registry/(:num)', 'ModelRegistryController::delete/$1');
    $routes->post('registry/(:num)/deploy', 'ModelRegistryController::deploy/$1');
    $routes->delete('registry/(:num)/deploy/(:num)', 'ModelRegistryController::undeploy/$1/$2');
    $routes->post('registry/(:num)/update', 'ModelRegistryController::refresh/$1');

    // --- Chat Playground (Phase 4) ---
    $routes->get('chat/sessions', 'ChatController::sessions_list');
    $routes->post('chat/sessions', 'ChatController::create');
    $routes->get('chat/sessions/(:num)', 'ChatController::show/$1');
    $routes->put('chat/sessions/(:num)', 'ChatController::rename/$1');
    $routes->delete('chat/sessions/(:num)', 'ChatController::destroy/$1');
    $routes->post('chat', 'ChatController::chat');
    $routes->post('generate', 'ChatController::generate');

    // --- Dashboard + Monitoring (Phase 5) ---
    $routes->get('dashboard', 'DashboardController::index');
    $routes->get('dashboard/stats', 'DashboardController::stats');
    $routes->get('dashboard/charts', 'DashboardController::charts');
    $routes->get('metrics', 'MetricsController::index');
    $routes->get('health', 'MetricsController::health');
    $routes->post('metrics/refresh', 'MetricsController::refresh');

    // --- API Gateway management + logs (Phase 6) ---
    $routes->get('apikeys', 'ApiKeysController::index');
    $routes->post('apikeys', 'ApiKeysController::create');
    $routes->put('apikeys/(:num)', 'ApiKeysController::update/$1');
    $routes->post('apikeys/(:num)/rotate', 'ApiKeysController::rotate/$1');
    $routes->delete('apikeys/(:num)', 'ApiKeysController::delete/$1');
    $routes->post('apikeys/(:num)/revoke', 'ApiKeysController::revoke/$1');
    $routes->post('apikeys/(:num)/tokens', 'ApiKeysController::tokens/$1');
    $routes->get('apikeys/(:num)/usage', 'ApiKeysController::usage/$1');
    $routes->get('apilogs', 'ApiLogsController::index');

    // --- Users / Roles / Audit / Notifications / Settings (Phase 7) ---
    $routes->get('users', 'UsersController::index');
    $routes->post('users', 'UsersController::create');
    $routes->put('users/(:num)', 'UsersController::update/$1');
    $routes->delete('users/(:num)', 'UsersController::delete/$1');

    $routes->get('roles', 'RolesController::index');
    $routes->get('roles/permissions', 'RolesController::permissions');
    $routes->post('roles', 'RolesController::create');
    $routes->put('roles/(:num)', 'RolesController::update/$1');
    $routes->delete('roles/(:num)', 'RolesController::delete/$1');

    $routes->get('audit', 'AuditController::index');

    $routes->get('notifications', 'NotificationsController::index');
    $routes->post('notifications/read', 'NotificationsController::read');
    $routes->post('notifications/broadcast', 'NotificationsController::broadcast');
    $routes->post('notifications/test', 'NotificationsController::test');

    $routes->get('settings/([a-z]+)', 'SettingsController::show/$1');
    $routes->put('settings/([a-z]+)', 'SettingsController::save/$1');

    // --- Prompt Library / Knowledge Base / Agents (Phase 8) ---
    $routes->get('prompts', 'PromptsController::index');
    $routes->post('prompts', 'PromptsController::create');
    $routes->put('prompts/(:num)', 'PromptsController::update/$1');
    $routes->delete('prompts/(:num)', 'PromptsController::delete/$1');

    $routes->get('knowledge', 'KnowledgeController::index');
    $routes->post('knowledge', 'KnowledgeController::create');
    $routes->get('knowledge/(:num)', 'KnowledgeController::show/$1');
    $routes->delete('knowledge/(:num)', 'KnowledgeController::delete/$1');
    $routes->post('knowledge/(:num)/documents', 'KnowledgeController::addDocument/$1');
    $routes->delete('knowledge/documents/(:num)', 'KnowledgeController::deleteDocument/$1');
    $routes->post('knowledge/(:num)/search', 'KnowledgeController::search/$1');
    $routes->post('knowledge/(:num)/reindex', 'KnowledgeController::reindex/$1');

    $routes->get('agents', 'AgentsController::index');
    $routes->post('agents', 'AgentsController::create');
    $routes->put('agents/(:num)', 'AgentsController::update/$1');
    $routes->delete('agents/(:num)', 'AgentsController::delete/$1');

    // --- Queue / Scheduler / Analytics (Phase 9) ---
    $routes->get('queue', 'QueueController::index');
    $routes->post('queue', 'QueueController::create');
    $routes->post('queue/work', 'QueueController::work');
    $routes->post('queue/reap', 'QueueController::reap');
    $routes->post('queue/(:num)/cancel', 'QueueController::cancel/$1');
    $routes->post('queue/(:num)/retry', 'QueueController::retry/$1');

    $routes->get('cron', 'CronController::index');
    $routes->put('cron/(:num)', 'CronController::update/$1');
    $routes->post('cron/(:num)/run', 'CronController::run/$1');

    $routes->get('analytics', 'AnalyticsController::index');

    // --- SinLama: Model Studio / Datasets / Training (v1.3) ---
    $routes->get('studio/presets', 'ModelStudioController::presets');
    $routes->post('studio/upload', 'ModelStudioController::upload');
    $routes->post('studio/create', 'ModelStudioController::create');
    $routes->post('studio/copy', 'ModelStudioController::copyModel');

    $routes->get('datasets', 'DatasetsController::index');
    $routes->post('datasets', 'DatasetsController::create');
    $routes->get('datasets/(:num)', 'DatasetsController::show/$1');
    $routes->post('datasets/(:num)/upload', 'DatasetsController::upload/$1');
    $routes->post('datasets/(:num)/speech', 'DatasetsController::speechUpload/$1');
    $routes->post('datasets/(:num)/dedupe', 'DatasetsController::dedupe/$1');
    $routes->post('datasets/(:num)/clean', 'DatasetsController::clean/$1');
    $routes->get('datasets/(:num)/export', 'DatasetsController::export/$1');
    $routes->delete('datasets/(:num)', 'DatasetsController::delete/$1');
    $routes->delete('datasets/items/(:num)', 'DatasetsController::deleteItem/$1');
    $routes->get('datasets/items/(:num)/audio', 'DatasetsController::audio/$1');

    $routes->get('training', 'TrainingController::index');
    $routes->post('training', 'TrainingController::create');
    $routes->put('training/(:num)', 'TrainingController::update/$1');
    $routes->delete('training/(:num)', 'TrainingController::delete/$1');
    $routes->post('training/(:num)/kit', 'TrainingController::generateKit/$1');
    $routes->get('training/(:num)/kit', 'TrainingController::downloadKit/$1');
    $routes->post('training/(:num)/report-token', 'TrainingProgressController::reportToken/$1');
    $routes->get('training/(:num)/live', 'TrainingProgressController::live/$1');
    $routes->post('training/(:num)/cancel', 'TrainingPipelinesController::cancel/$1');
    $routes->post('training/(:num)/retry', 'TrainingPipelinesController::retry/$1');
    $routes->get('training/pipelines', 'TrainingPipelinesController::index');
    $routes->get('storage', 'StorageController::index');
    $routes->get('storage/nodes/(:num)', 'StorageController::show/$1');
    $routes->post('storage/nodes', 'StorageController::create');
    $routes->put('storage/nodes/(:num)', 'StorageController::update/$1');
    $routes->delete('storage/nodes/(:num)', 'StorageController::delete/$1');
    $routes->post('storage/nodes/(:num)/test', 'StorageController::test/$1');
    $routes->post('storage/nodes/(:num)/status', 'StorageController::status/$1');
    $routes->post('storage/nodes/(:num)/allocations', 'StorageController::allocate/$1');
    $routes->delete('storage/allocations/(:num)', 'StorageController::unallocate/$1');
    $routes->post('storage/rules', 'StorageController::ruleCreate');
    $routes->put('storage/rules/(:num)', 'StorageController::ruleUpdate/$1');
    $routes->delete('storage/rules/(:num)', 'StorageController::ruleDelete/$1');
    $routes->post('storage/alerts/(:num)/ack', 'StorageController::ack/$1');
    $routes->get('storage/files', 'StorageFilesController::index');
    $routes->post('storage/files', 'StorageFilesController::upload');
    $routes->get('storage/files/(:num)', 'StorageFilesController::show/$1');
    $routes->get('storage/files/(:num)/download', 'StorageFilesController::download/$1');
    $routes->put('storage/files/(:num)', 'StorageFilesController::rename/$1');
    $routes->delete('storage/files/(:num)', 'StorageFilesController::delete/$1');
    $routes->post('storage/files/(:num)/transfer', 'StorageFilesController::transfer/$1');
    $routes->get('storage/policies', 'StorageFilesController::policies');
    $routes->post('storage/policies', 'StorageFilesController::policySave');
    $routes->put('storage/policies/(:num)', 'StorageFilesController::policySave/$1');
    $routes->delete('storage/policies/(:num)', 'StorageFilesController::policyDelete/$1');
    $routes->get('storage/tasks', 'StorageFilesController::tasks');
    $routes->post('storage/tasks/(:num)/retry', 'StorageFilesController::retry/$1');
    $routes->get('storage/backups', 'StorageFilesController::backups');
    $routes->put('storage/backups/(:num)', 'StorageFilesController::backupSave/$1');
    $routes->post('storage/backups/(:num)/run', 'StorageFilesController::backupRun/$1');
    $routes->get('storage/restore', 'StorageFilesController::restoreStatus');
    $routes->post('storage/backups/runs/(:num)/restore', 'StorageFilesController::restore/$1');
    $routes->get('ml-models', 'MlModelsController::index');
    $routes->post('ml-models/table', 'MlModelsController::createTable');
    $routes->post('ml-models/(:num)/predict', 'MlModelsController::predict/$1');
    $routes->delete('ml-models/(:num)', 'MlModelsController::delete/$1');
    $routes->post('training/pipelines', 'TrainingPipelinesController::create');
    $routes->put('training/pipelines/(:num)', 'TrainingPipelinesController::update/$1');
    $routes->delete('training/pipelines/(:num)', 'TrainingPipelinesController::delete/$1');
    $routes->post('training/pipelines/(:num)/run', 'TrainingPipelinesController::run/$1');
    $routes->post('servers/(:num)/agent-token', 'TrainingPipelinesController::agentToken/$1');

    // --- User portal + compute allocations ---
    $routes->get('portal/overview', 'PortalController::overview');
    $routes->get('portal/nodes', 'PortalController::nodes');
    $routes->get('portal/datasets', 'PortalController::datasetsIndex');
    $routes->post('portal/datasets', 'PortalController::datasetCreate');
    $routes->get('portal/datasets/(:num)', 'PortalController::datasetShow/$1');
    $routes->post('portal/datasets/(:num)/upload', 'PortalController::datasetUpload/$1');
    $routes->delete('portal/datasets/(:num)', 'PortalController::datasetDelete/$1');
    $routes->get('portal/jobs', 'PortalController::jobsIndex');
    $routes->post('portal/jobs', 'PortalController::jobCreate');
    $routes->get('portal/jobs/(:num)', 'PortalController::jobShow/$1');
    $routes->put('portal/jobs/(:num)/nodes', 'PortalController::jobNodes/$1');
    $routes->post('portal/jobs/(:num)/cancel', 'PortalController::jobCancel/$1');
    $routes->post('portal/jobs/(:num)/kit', 'PortalController::jobKit/$1');
    $routes->get('portal/jobs/(:num)/kit', 'PortalController::jobKitDownload/$1');
    $routes->get('compute/overview', 'ComputeController::overview');
    $routes->post('compute/allocations', 'ComputeController::allocationSave');
    $routes->put('compute/allocations/(:num)', 'ComputeController::allocationUpdate/$1');
    $routes->delete('compute/allocations/(:num)', 'ComputeController::allocationDelete/$1');
    $routes->put('compute/nodes/(:num)', 'ComputeController::nodeUpdate/$1');
    $routes->get('compute/usage', 'ComputeController::usage');
    $routes->get('compute/jobs', 'ComputeController::jobs');
    $routes->put('compute/jobs/(:num)/placement', 'ComputeController::placement/$1');
    $routes->put('compute/jobs/(:num)/nodes/(:num)', 'ComputeController::nodeStatus/$1/$2');

    // --- Speech to text (Whisper Sinhala via the local aistudio-asr service) ---
    $routes->get('speech/status', 'SpeechController::status');
    $routes->post('speech/transcribe', 'SpeechController::transcribe');
    $routes->get('speech/voices', 'SpeechController::voices');
    $routes->post('speech/tts', 'SpeechController::tts');
    $routes->post('speech/tts/preview', 'SpeechController::ttsPreview');

    // --- WorkSuite Sinhala AI Engine: build & release zone (v1.5, docs/sinhala-ai-engine) ---
    $routes->get('engine/overview', 'EngineController::overview');
    $routes->put('engine/datasets/(:num)/rights', 'EngineController::datasetRights/$1');
    $routes->post('engine/datasets/(:num)/freeze', 'EngineController::datasetFreeze/$1');
    $routes->post('engine/datasets/(:num)/withdraw', 'EngineController::datasetWithdraw/$1');
    $routes->put('engine/training/(:num)/lineage', 'EngineController::trainingLineage/$1');
    $routes->get('engine/evaluations', 'EngineController::evaluations');
    $routes->post('engine/evaluations', 'EngineController::createEvaluation');
    $routes->post('engine/evaluations/(:num)/approve', 'EngineController::approveEvaluation/$1');
    $routes->get('engine/packages', 'EngineController::packages');
    $routes->post('engine/packages', 'EngineController::createPackage');
    $routes->post('engine/packages/rollback', 'EngineController::rollback');
    $routes->post('engine/packages/(:num)/transition', 'EngineController::transition/$1');
    $routes->get('engine/packages/(:num)/manifest', 'EngineController::manifest/$1');
    $routes->get('engine/evaluations/(:num)', 'EngineController::evaluation/$1');
    $routes->get('engine/packages/(:num)', 'EngineController::package/$1');
    $routes->post('engine/packages/(:num)/artifacts', 'EngineController::uploadArtifact/$1');
    $routes->delete('engine/packages/(:num)/artifacts', 'EngineController::deleteArtifact/$1');
    $routes->get('engine/approvals', 'EngineController::approvals');
    $routes->get('engine/bindings', 'EngineController::bindings');
    $routes->put('engine/bindings', 'EngineController::bind');
    $routes->post('engine/bindings/rollback', 'EngineController::bindingRollback');
});

/*
 * Unified OpenAI-compatible gateway: point any OpenAI SDK at {host}/api/openai/v1 (v1.32).
 */
$routes->group('api/openai/v1', ['namespace' => 'App\Controllers\Api\Gateway', 'filter' => 'apikey'], static function ($routes) {
    $routes->get('models', 'OpenAIController::models');
    $routes->get('models/(:any)', 'OpenAIController::model/$1');
    $routes->post('chat/completions', 'OpenAIController::chatCompletions');
    $routes->post('completions', 'OpenAIController::completions');
    $routes->post('embeddings', 'OpenAIController::embeddings');
    $routes->post('audio/transcriptions', 'OpenAIController::transcriptions');
    $routes->post('audio/translations', 'OpenAIController::translations');
    $routes->post('audio/speech', 'OpenAIController::speech');
});

// OAuth 2.0 client_credentials: exchange a key + secret for a short-lived JWT access token.
$routes->post('api/v1/oauth/token', 'Api\Gateway\OAuthController::token');

/*
 * External API gateway (key/secret auth) — Phase 6.
 */
$routes->group('api/v1', ['namespace' => 'App\Controllers\Api\Gateway', 'filter' => 'apikey'], static function ($routes) {
    $routes->get('models', 'GatewayController::models');
    $routes->post('chat', 'GatewayController::chat');
    $routes->post('chat/completions', 'OpenAIController::chatCompletions'); // OpenAI-compatible (same as /api/openai/v1)
    $routes->post('generate', 'GatewayController::generate');
    $routes->post('embeddings', 'GatewayController::embeddings');
    $routes->post('translate', 'GatewayController::translate');   // SinLama (v1.3)
    $routes->post('summarize', 'GatewayController::summarize');   // SinLama (v1.3)
    $routes->get('catalog', 'DownloadsController::catalog');
    $routes->get('classifiers', 'ClassifyController::index');
    $routes->post('classify', 'ClassifyController::classify');                      // downloads (v1.14)
    $routes->post('predict', 'ClassifyController::predict');                        // table models (v1.26)
    $routes->get('packages/(:segment)/files', 'DownloadsController::file/$1');
    $routes->get('datasets/(:num)/download', 'DownloadsController::dataset/$1');
});
