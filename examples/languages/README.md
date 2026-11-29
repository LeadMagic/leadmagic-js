# LeadMagic HTTP examples

Each program runs Email Validation, Email Finder, Company Enrichment and Company Funding, then submits an email validation job, waits for completion and reads the CSV. The examples default to LeadMagic’s keyless sandbox. They use synthetic inputs and print a completion message. Production applications can call the same API routes on the live origin using a workspace API key held on their server.

Run these commands from the repository root. The optional first program argument selects a local fixture URL.

| Language                   | Run against the sandbox                                                   |
| -------------------------- | ------------------------------------------------------------------------- |
| [Python](python/enrich.py) | `python3 examples/languages/python/enrich.py`                             |
| [Go](go/main.go)           | `go run examples/languages/go/main.go`                                    |
| [Java](java)               | `mvn -q -f examples/languages/java/pom.xml compile exec:java`             |
| [C#](csharp)               | `dotnet run --project examples/languages/csharp/LeadMagic.Sandbox.csproj` |
| [PHP](php/enrich.php)      | `php examples/languages/php/enrich.php` (PHP 8 with cURL)                 |
| [Ruby](ruby/enrich.rb)     | `ruby examples/languages/ruby/enrich.rb`                                  |
| [Rust](rust)               | `cargo run --locked --manifest-path examples/languages/rust/Cargo.toml`   |
| [Swift](swift/main.swift)  | `swift examples/languages/swift/main.swift`                               |
| [Kotlin](kotlin)           | `mvn -q -f examples/languages/kotlin/pom.xml compile exec:java`           |

CI runs each program against a loopback HTTP fixture and verifies all four request bodies, submission, polling and download. Run the same check locally with `python3 scripts/test-language.py python`, replacing the last argument with the language directory name. The JVM examples use Java 21 and Maven. The C# example targets .NET 10.

[API reference](https://leadmagic.io/docs) · [Bulk Queue guide](../../docs/bulk.md) · [JavaScript and TypeScript package](../../packages/leadmagic)
