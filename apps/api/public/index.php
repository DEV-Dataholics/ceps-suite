<?php

declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PATCH, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once dirname(__DIR__) . '/src/Database.php';
require_once dirname(__DIR__) . '/src/Controllers/BootstrapController.php';
require_once dirname(__DIR__) . '/src/Controllers/ChecadasController.php';

$uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// Normalize /api/v1 prefix
if (str_starts_with($uri, '/api/v1')) {
    $route = substr($uri, 7) ?: '/';
} elseif (str_starts_with($uri, '/api')) {
    $route = substr($uri, 4) ?: '/';
} else {
    $route = $uri;
}

try {
    if ($method === 'GET' && ($route === '/health' || $route === '/')) {
        echo json_encode(\CepsSuite\Controllers\BootstrapController::health(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/catalogos') {
        echo json_encode(\CepsSuite\Controllers\BootstrapController::catalogos(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/checadas') {
        echo json_encode(\CepsSuite\Controllers\ChecadasController::index(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'POST' && $route === '/checadas') {
        echo json_encode(\CepsSuite\Controllers\ChecadasController::create(), JSON_UNESCAPED_UNICODE);
        exit;
    }
    if ($method === 'GET' && $route === '/checadas/export-excel') {
        \CepsSuite\Controllers\ChecadasController::exportExcel();
    }
    if ($method === 'GET' && preg_match('#^/checadas/selfie/([^/]+)$#', $route, $m)) {
        \CepsSuite\Controllers\ChecadasController::servirSelfie($m[1]);
    }

    http_response_code(404);
    echo json_encode(['status' => 'error', 'message' => "Ruta no encontrada: {$method} {$route}"], JSON_UNESCAPED_UNICODE);
} catch (\Throwable $e) {
    http_response_code(500);
    echo json_encode(['status' => 'error', 'message' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
}
