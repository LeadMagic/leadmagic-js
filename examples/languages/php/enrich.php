<?php
declare(strict_types=1);

$base = rtrim($argv[1] ?? 'https://leadmagic.io/playground/api/sandbox', '/');

$parts = parse_url($base);
$local = $parts !== false && ($parts['scheme'] ?? '') === 'http'
    && in_array($parts['host'] ?? '', ['localhost', '127.0.0.1', '[::1]'], true)
    && !array_intersect(['user', 'pass', 'query', 'fragment'], array_keys($parts));
if ($base !== 'https://leadmagic.io/playground/api/sandbox' && !$local) {
    throw new InvalidArgumentException('Use the public sandbox or a local test server');
}

function request(string $base, string $path, ?array $payload = null, bool $csv = false): array|string
{
    $handle = curl_init($base . $path);
    curl_setopt_array($handle, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_FOLLOWLOCATION => false,
    ]);
    if ($payload !== null) {
        curl_setopt($handle, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
        curl_setopt($handle, CURLOPT_POSTFIELDS, json_encode($payload, JSON_THROW_ON_ERROR));
    }
    $body = curl_exec($handle);
    $status = curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    if ($body === false || $status < 200 || $status >= 300) {
        throw new RuntimeException("HTTP $status on $path");
    }
    if ($csv) {
        if (!str_starts_with((string) curl_getinfo($handle, CURLINFO_CONTENT_TYPE), 'text/csv')) {
            throw new RuntimeException('Expected CSV');
        }
        return $body;
    }
    return json_decode($body, true, 512, JSON_THROW_ON_ERROR);
}

$email = ['email' => 'ada@example.com'];
$company = ['company_domain' => 'example.com'];
foreach ([
    ['/v1/people/email-validation', $email, ['email_status']],
    ['/v1/people/email-finder', ['full_name' => 'Ada Example', 'domain' => 'example.com'], ['email']],
    ['/v3/companies/search', $company, ['company', 'companies']],
    ['/v1/companies/company-funding', $company, ['financialInfo']],
] as [$path, $input, $fields]) {
    $result = request($base, $path, $input);
    if (array_intersect($fields, array_keys($result)) === []) {
        throw new RuntimeException("Unexpected response for $path");
    }
}

$accepted = request($base, '/bulk/submit', ['product' => 'email_validation', 'rows' => [$email]]);
$job = $accepted['jobId'] ?? null;
if (!is_string($job) || !preg_match('/\A[A-Za-z0-9_-]{1,180}\z/', $job)) {
    throw new RuntimeException('Invalid job ID');
}
$path = "/bulk/jobs/$job";
$deadline = hrtime(true) + 60_000_000_000;
while (true) {
    if (hrtime(true) >= $deadline) {
        throw new RuntimeException('Job timed out');
    }
    $state = request($base, $path)['status'];
    if ($state === 'completed') {
        break;
    }
    if (in_array($state, ['failed', 'canceled', 'paused'], true)) {
        throw new RuntimeException("Job stopped with status $state");
    }
    sleep(1);
}
$rows = preg_split('/\R/', trim(request($base, "$path/download", csv: true)));
if (count($rows) < 2 || !str_contains($rows[0], 'row_index')) {
    throw new RuntimeException('Missing CSV rows');
}
echo "Four lookups and the bulk CSV completed.\n";
