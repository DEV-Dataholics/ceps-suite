<?php

namespace CepsSuite;

use PDO;

class Database
{
    private static ?PDO $pdo = null;

    public static function conn(): PDO
    {
        if (self::$pdo !== null) {
            return self::$pdo;
        }
        date_default_timezone_set('America/Ciudad_Juarez');

        $envPath = dirname(__DIR__) . '/.env';
        $env = [];
        if (is_file($envPath)) {
            foreach (file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
                $line = trim($line);
                if ($line === '' || str_starts_with($line, '#') || !str_contains($line, '=')) {
                    continue;
                }
                [$k, $v] = explode('=', $line, 2);
                $env[trim($k)] = trim($v, " \t\n\r\0\x0B\"'");
            }
        }
        $host = $env['DB_HOST'] ?? 'localhost';
        $name = $env['DB_NAME'] ?? 'noodluis_ceps_suite';
        $user = $env['DB_USER'] ?? 'noodluis_dev_cepssuite';
        $pass = $env['DB_PASS'] ?? '';
        $dsn = "mysql:host={$host};dbname={$name};charset=utf8mb4";
        self::$pdo = new PDO($dsn, $user, $pass, [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        try {
            self::$pdo->exec("SET time_zone = 'America/Ciudad_Juarez'");
        } catch (\Throwable $e) {
            $offset = (new \DateTime('now', new \DateTimeZone('America/Ciudad_Juarez')))->format('P');
            self::$pdo->exec("SET time_zone = '{$offset}'");
        }
        return self::$pdo;
    }
}
