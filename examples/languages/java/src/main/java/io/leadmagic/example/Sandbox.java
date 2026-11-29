package io.leadmagic.example;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;

public final class Sandbox {
    private static final String SANDBOX = "https://leadmagic.io/playground/api/sandbox";
    private static final int MAX_BYTES = 1024 * 1024;
    private static final ObjectMapper JSON = new ObjectMapper();
    private final String base;

    private Sandbox(String address) {
        var uri = URI.create(address);
        boolean fixture = "http".equals(uri.getScheme()) && uri.getHost() != null
            && Set.of("localhost", "127.0.0.1", "[::1]").contains(uri.getHost())
            && uri.getUserInfo() == null && uri.getQuery() == null && uri.getFragment() == null;
        base = address.endsWith("/") ? address.substring(0, address.length() - 1) : address;
        require(SANDBOX.equals(base) || fixture, "Use the public sandbox or a loopback fixture.");
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new IllegalStateException(message);
    }

    private byte[] request(String path, Map<String, ?> body, boolean csv, int timeoutMs) throws Exception {
        var connection = (HttpURLConnection) URI.create(base + path).toURL().openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(timeoutMs);
        connection.setReadTimeout(timeoutMs);
        connection.setRequestProperty("Accept", csv ? "text/csv" : "application/json");
        try {
            if (body != null) {
                connection.setRequestMethod("POST");
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                try (var stream = connection.getOutputStream()) {
                    JSON.writeValue(stream, body);
                }
            }
            int status = connection.getResponseCode();
            require(status == 200 || (path.equals("/bulk/submit") && status == 202), "Unexpected HTTP " + status);
            if (csv) {
                var contentType = connection.getContentType();
                require(contentType != null && contentType.split(";", 2)[0].equalsIgnoreCase("text/csv"), "Expected CSV.");
            }
            try (var stream = connection.getInputStream()) {
                byte[] bytes = stream.readNBytes(MAX_BYTES + 1);
                require(bytes.length <= MAX_BYTES, "Response exceeded 1 MiB.");
                return bytes;
            }
        } finally {
            connection.disconnect();
        }
    }

    private JsonNode json(String path, Map<String, ?> body, int timeoutMs) throws Exception {
        var value = JSON.readTree(request(path, body, false, timeoutMs));
        require(value != null && value.isObject(), "Expected a JSON object.");
        return value;
    }

    private void run() throws Exception {
        var email = Map.of("email", "ada@example.com");
        var company = Map.of("company_domain", "example.com");
        require(json("/v1/people/email-validation", email, 10_000).path("email_status").isTextual(), "Missing validation status.");
        var finder = json("/v1/people/email-finder", Map.of("full_name", "Ada Example", "domain", "example.com"), 10_000);
        require(finder.path("email").isTextual() || finder.path("email").isNull(), "Missing finder result.");
        var profile = json("/v3/companies/search", company, 10_000);
        require(profile.path("companies").isArray() || profile.path("company").isObject(), "Missing company result.");
        var funding = json("/v1/companies/company-funding", company, 10_000);
        require(funding.path("basicInfo").isObject() && funding.path("financialInfo").isObject(), "Missing funding profile.");

        var submission = json("/bulk/submit", Map.of("product", "email_validation", "rows", List.of(email)), 10_000);
        String jobId = submission.path("jobId").asText("");
        require(submission.path("jobId").isTextual() && jobId.matches("[A-Za-z0-9_-]{1,180}"), "Invalid job ID.");
        String jobPath = "/bulk/jobs/" + jobId;
        long deadline = System.nanoTime() + Duration.ofSeconds(60).toNanos();
        for (;;) {
            long remainingMs = Duration.ofNanos(deadline - System.nanoTime()).toMillis();
            require(remainingMs > 0, "Polling timed out.");
            var job = json(jobPath, null, (int) Math.min(10_000, remainingMs));
            require(jobId.equals(job.path("job_id").textValue()), "Unexpected job ID.");
            String status = job.path("status").asText("");
            if (status.equals("completed")) break;
            require(Set.of("queued", "pending", "uploaded", "running", "processing").contains(status), "Job did not complete.");
            Thread.sleep(Math.min(1000, remainingMs));
        }
        String csv = new String(request(jobPath + "/download", null, true, 10_000), StandardCharsets.UTF_8);
        var lines = csv.lines().limit(2).toList();
        require(lines.size() == 2 && !lines.get(1).isBlank()
            && Arrays.asList(lines.getFirst().split(",")).contains("row_index"), "Expected a CSV header and one result row.");
        System.out.println("Four sandbox lookups and the bulk CSV download passed.");
    }

    public static void main(String[] args) throws Exception {
        new Sandbox(args.length == 0 ? SANDBOX : args[0]).run();
    }
}
