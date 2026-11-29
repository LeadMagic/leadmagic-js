package io.leadmagic.example

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import java.net.HttpURLConnection
import java.net.URI
import java.time.Duration

private const val SANDBOX = "https://leadmagic.io/playground/api/sandbox"
private const val MAX_BYTES = 1024 * 1024

private class Sandbox(address: String) {
    private val base = address.removeSuffix("/")
    private val json = ObjectMapper()

    init {
        val uri = URI.create(base)
        val fixture = uri.scheme == "http" && uri.host in setOf("localhost", "127.0.0.1", "[::1]") &&
            uri.userInfo == null && uri.query == null && uri.fragment == null
        require(base == SANDBOX || fixture) { "Use the public sandbox or a loopback fixture." }
    }

    private fun request(path: String, body: Map<String, Any>? = null, csv: Boolean = false, timeout: Int = 10_000): ByteArray {
        val connection = URI.create(base + path).toURL().openConnection() as HttpURLConnection
        connection.instanceFollowRedirects = false
        connection.connectTimeout = timeout
        connection.readTimeout = timeout
        connection.setRequestProperty("Accept", if (csv) "text/csv" else "application/json")
        try {
            if (body != null) {
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { json.writeValue(it, body) }
            }
            val status = connection.responseCode
            check(status == 200 || (path == "/bulk/submit" && status == 202)) { "Unexpected HTTP $status" }
            if (csv) check(connection.contentType?.substringBefore(';').equals("text/csv", ignoreCase = true)) { "Expected CSV." }
            return connection.inputStream.use { it.readNBytes(MAX_BYTES + 1) }.also {
                check(it.size <= MAX_BYTES) { "Response exceeded 1 MiB." }
            }
        } finally {
            connection.disconnect()
        }
    }

    private fun objectAt(path: String, body: Map<String, Any>? = null, timeout: Int = 10_000): JsonNode =
        json.readTree(request(path, body, timeout = timeout)).also { check(it?.isObject == true) { "Expected a JSON object." } }

    fun run() {
        val email = mapOf("email" to "ada@example.com")
        val company = mapOf("company_domain" to "example.com")
        check(objectAt("/v1/people/email-validation", email).path("email_status").isTextual) { "Missing validation status." }
        val finder = objectAt("/v1/people/email-finder", mapOf("full_name" to "Ada Example", "domain" to "example.com"))
        check(finder.path("email").let { it.isTextual || it.isNull }) { "Missing finder result." }
        val profile = objectAt("/v3/companies/search", company)
        check(profile.path("companies").isArray || profile.path("company").isObject) { "Missing company result." }
        val funding = objectAt("/v1/companies/company-funding", company)
        check(funding.path("basicInfo").isObject && funding.path("financialInfo").isObject) { "Missing funding profile." }

        val accepted = objectAt("/bulk/submit", mapOf("product" to "email_validation", "rows" to listOf(email)))
        val jobId = accepted.path("jobId").textValue()
        check(jobId != null && Regex("[A-Za-z0-9_-]{1,180}").matches(jobId)) { "Invalid job ID." }
        val jobPath = "/bulk/jobs/$jobId"
        val deadline = System.nanoTime() + Duration.ofSeconds(60).toNanos()
        while (true) {
            val remaining = Duration.ofNanos(deadline - System.nanoTime()).toMillis()
            check(remaining > 0) { "Polling timed out." }
            val job = objectAt(jobPath, timeout = minOf(10_000L, remaining).toInt())
            check(job.path("job_id").textValue() == jobId) { "Unexpected job ID." }
            val status = job.path("status").textValue()
            if (status == "completed") break
            check(status in setOf("queued", "pending", "uploaded", "running", "processing")) { "Job did not complete." }
            Thread.sleep(minOf(1000L, remaining))
        }
        val csv = request("$jobPath/download", csv = true).decodeToString()
        val lines = csv.lineSequence().take(2).toList()
        check(lines.size == 2 && lines[1].isNotBlank() && "row_index" in lines[0].split(',')) { "Expected a CSV header and one result row." }
        println("Four sandbox lookups and the bulk CSV download passed.")
    }
}

fun main(args: Array<String>) = Sandbox(args.firstOrNull() ?: SANDBOX).run()
