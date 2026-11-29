import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

private let hostedSandbox = "https://leadmagic.io/playground/api/sandbox"
private typealias Object = [String: Any]

private struct ExampleError: Error, CustomStringConvertible {
    let description: String
    init(_ message: String) { description = message }
}

// Keep every request on its configured sandbox origin.
private final class SandboxSession: NSObject, URLSessionTaskDelegate {
    func urlSession(
        _ session: URLSession, task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}

private struct Sandbox {
    let base: URL
    let session: URLSession

    init(_ argument: String) throws {
        guard let parts = URLComponents(string: argument),
              let url = parts.url, parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil else {
            throw ExampleError("Invalid sandbox URL")
        }
        let loopback = parts.scheme == "http" && ["localhost", "127.0.0.1", "::1", "[::1]"].contains(parts.host ?? "")
        guard argument == hostedSandbox || argument == hostedSandbox + "/" || loopback else {
            throw ExampleError("Use the hosted sandbox or an HTTP loopback fixture")
        }
        base = url
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.urlCredentialStorage = nil
        configuration.timeoutIntervalForResource = 15
        session = URLSession(configuration: configuration, delegate: SandboxSession(), delegateQueue: nil)
    }

    func request(_ path: String, input: Object? = nil, timeout: TimeInterval = 15) async throws -> Data {
        var request = URLRequest(url: base.appendingPathComponent(path))
        request.timeoutInterval = timeout
        if let input {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: input)
        }
        let (data, response) = try await session.data(for: request)
        guard let response = response as? HTTPURLResponse,
              (200..<300).contains(response.statusCode) else {
            throw ExampleError("Unexpected HTTP status at \(path)")
        }
        guard data.count <= 1024 * 1024 else { throw ExampleError("Unexpectedly large sandbox response") }
        return data
    }

    func json(_ path: String, input: Object? = nil, timeout: TimeInterval = 15) async throws -> Object {
        let data = try await request(path, input: input, timeout: timeout)
        guard let result = try JSONSerialization.jsonObject(with: data) as? Object else {
            throw ExampleError("Expected JSON object at \(path)")
        }
        return result
    }
}

private func run() async throws {
    let api = try Sandbox(CommandLine.arguments.dropFirst().first ?? hostedSandbox)
    defer { api.session.invalidateAndCancel() }
    let email = ["email": "ada@example.com"]
    let company = ["company_domain": "example.com"]

    let validation = try await api.json("v1/people/email-validation", input: email)
    guard ["valid", "invalid", "unknown"].contains(validation["email_status"] as? String ?? "") else {
        throw ExampleError("Unexpected email validation response")
    }
    let finder = try await api.json("v1/people/email-finder", input: ["full_name": "Ada Example", "domain": "example.com"])
    guard finder["email"] is String || finder["email"] is NSNull else { throw ExampleError("Unexpected finder response") }
    let enrichment = try await api.json("v3/companies/search", input: company)
    guard enrichment["companies"] is [Object] || enrichment["company"] is Object else {
        throw ExampleError("Unexpected enrichment response")
    }
    let funding = try await api.json("v1/companies/company-funding", input: company)
    guard funding["financialInfo"] is Object else { throw ExampleError("Unexpected funding response") }

    let job = try await api.json("bulk/submit", input: ["product": "email_validation", "rows": [email]])
    let safeID = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-")
    guard let id = job["jobId"] as? String, (1...180).contains(id.utf8.count),
          id.unicodeScalars.allSatisfy(safeID.contains) else { throw ExampleError("Invalid job ID") }
    let path = "bulk/jobs/\(id)"
    let deadline = ProcessInfo.processInfo.systemUptime + 60
    while true {
        let remaining = deadline - ProcessInfo.processInfo.systemUptime
        guard remaining > 0 else { throw ExampleError("Job wait timed out") }
        let status = try await api.json(path, timeout: min(15, remaining))["status"] as? String
        if status == "completed" { break }
        guard ["uploaded", "ingesting", "ingested", "pending", "queued", "running", "processing", "pausing", "paused", "finalizing"].contains(status ?? "") else {
            throw ExampleError("Job did not reach completion")
        }
        try await Task.sleep(for: .seconds(1))
    }
    let data = try await api.request(path + "/download")
    let lines = String(decoding: data, as: UTF8.self).split(whereSeparator: \.isNewline)
    guard lines.count >= 2, let header = lines.first,
          header.split(separator: ",").contains(where: { $0.trimmingCharacters(in: CharacterSet(charactersIn: "\"")) == "row_index" }) else {
        throw ExampleError("Invalid job CSV")
    }
    print("Four lookups and the sandbox bulk CSV completed.")
}

do {
    try await run()
} catch {
    FileHandle.standardError.write(Data("\(error)\n".utf8))
    exit(1)
}
