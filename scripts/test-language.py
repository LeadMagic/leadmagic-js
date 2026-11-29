"""Run one language example with a local, credential-free copy of the HTTP contract."""

import json
import subprocess
import sys
import threading
import uuid
from http.server import BaseHTTPRequestHandler, HTTPServer

EMAIL = {"email": "ada@example.com"}
COMPANY = {"company_domain": "example.com"}
LOOKUPS = {
    "/v1/people/email-validation": (EMAIL, {**EMAIL, "email_status": "valid", "message": "Valid", "credits_consumed": 0}),
    "/v1/people/email-finder": ({"full_name": "Ada Example", "domain": "example.com"}, {**EMAIL, "status": "valid", "message": "Found", "credits_consumed": 0}),
    "/v3/companies/search": (COMPANY, {"found": True, "companies": [COMPANY], "credits_consumed": 0}),
    "/v1/companies/company-funding": (COMPANY, {"basicInfo": {"companyName": "Example"}, "financialInfo": {"fundingHistory": []}, "credits_consumed": 0}),
}


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, value, media_type="application/json"):
        data = value.encode() if isinstance(value, str) else json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type", media_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.headers.get("Authorization") or self.headers.get("X-API-Key"):
            self.reply(400, {"error": "Examples must run without credentials"})
            return
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path in LOOKUPS:
            expected, result = LOOKUPS[self.path]
            if body != expected or self.headers.get_content_type() != "application/json":
                self.reply(422, {"error": "Unexpected lookup payload"})
                return
            self.server.lookups.add(self.path)
            self.reply(200, result)
        elif self.path == "/bulk/submit" and body == {"product": "email_validation", "rows": [EMAIL]} and not self.server.accepted:
            self.server.accepted = True
            self.reply(202, {"jobId": self.server.job, "status": "queued", "totalRows": 1})
        else:
            self.reply(400, {"error": "Unexpected submission"})

    def do_GET(self):
        job = "/bulk/jobs/" + self.server.job
        if not self.server.accepted:
            self.reply(404, {})
        elif self.path == job:
            self.server.reads += 1
            self.reply(200, {"job_id": self.server.job, "status": "completed" if self.server.reads >= 2 else "running", "total_rows": 1})
        elif self.path == job + "/download" and self.server.reads >= 2:
            self.server.downloaded = True
            self.reply(200, "row_index,email,status\n0,ada@example.com,valid\n", "text/csv")
        else:
            self.reply(404, {})


EXAMPLES = "examples/languages"
COMMANDS = {
    "python": [sys.executable, f"{EXAMPLES}/python/enrich.py", "{baseUrl}"],
    "go": ["go", "run", f"{EXAMPLES}/go/main.go", "{baseUrl}"],
    "csharp": ["dotnet", "run", "--project", f"{EXAMPLES}/csharp/LeadMagic.Sandbox.csproj", "--", "{baseUrl}"],
    "php": ["php", f"{EXAMPLES}/php/enrich.php", "{baseUrl}"],
    "ruby": ["ruby", f"{EXAMPLES}/ruby/enrich.rb", "{baseUrl}"],
    "rust": ["cargo", "run", "--locked", "--quiet", "--manifest-path", f"{EXAMPLES}/rust/Cargo.toml", "--", "{baseUrl}"],
    "swift": ["swift", f"{EXAMPLES}/swift/main.swift", "{baseUrl}"],
}
for language in ("java", "kotlin"):
    COMMANDS[language] = ["mvn", "-B", "-q", "-f", f"{EXAMPLES}/{language}/pom.xml", "compile", "exec:java", "-Dexec.args={baseUrl}"]


def main(command):
    if not command or not any("{baseUrl}" in arg for arg in command):
        raise SystemExit('Usage: test-language.py <command> ... "{baseUrl}"')
    with HTTPServer(("127.0.0.1", 0), Fixture) as server:
        server.job = uuid.uuid4().hex
        server.accepted = server.downloaded = False
        server.lookups = set()
        server.reads = 0
        base_url = "http://127.0.0.1:" + str(server.server_port)
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            subprocess.run([arg.replace("{baseUrl}", base_url) for arg in command], check=True, timeout=600)
            if server.lookups != set(LOOKUPS) or not server.downloaded:
                raise RuntimeError("The example did not complete all four products and the queue lifecycle")
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    args = sys.argv[1:]
    main(COMMANDS[args[0]] if len(args) == 1 and args[0] in COMMANDS else args)
