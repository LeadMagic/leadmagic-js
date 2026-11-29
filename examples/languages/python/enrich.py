"""Run the four lookups and recover a bulk job using Python's standard library."""

import json
import re
import sys
import time
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

SANDBOX = "https://leadmagic.io/playground/api/sandbox"


def run(base_url=SANDBOX):
    target = urlsplit(base_url)
    if base_url != SANDBOX and not (target.scheme == "http" and target.hostname in ("127.0.0.1", "localhost", "::1") and not (target.username or target.password or target.query or target.fragment)):
        raise ValueError("Use the public sandbox or a local test server")

    def request(path, payload=None, csv=False):
        data = json.dumps(payload).encode() if payload is not None else None
        headers = {"Content-Type": "application/json"} if data is not None else {}
        req = Request(base_url.rstrip("/") + path, data=data, headers=headers)
        with urlopen(req, timeout=15) as response:
            if csv:
                if response.headers.get_content_type() != "text/csv":
                    raise ValueError("Expected a CSV response")
                return response.read().decode()
            return json.load(response)

    email = {"email": "ada@example.com"}
    company = {"company_domain": "example.com"}
    lookups = [
        ("/v1/people/email-validation", email, "email_status"),
        ("/v1/people/email-finder", {"full_name": "Ada Example", "domain": "example.com"}, "email"),
        ("/v3/companies/search", company, "companies"),
        ("/v1/companies/company-funding", company, "financialInfo"),
    ]
    for path, payload, field in lookups:
        result = request(path, payload)
        if field not in result and not (field == "companies" and "company" in result):
            raise ValueError(f"Unexpected response for {path}")

    accepted = request("/bulk/submit", {"product": "email_validation", "rows": [email]})
    job_id = accepted.get("jobId")
    if not isinstance(job_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,180}", job_id):
        raise ValueError("Expected a job ID")

    path = f"/bulk/jobs/{job_id}"
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        state = request(path)["status"]
        if state == "completed":
            csv = request(path + "/download", csv=True).splitlines()
            if len(csv) < 2 or "row_index" not in csv[0]:
                raise ValueError("Missing result rows")
            return
        if state in {"failed", "canceled", "paused"}:
            raise RuntimeError(f"Job stopped with status {state}")
        time.sleep(1)
    raise TimeoutError("Bulk job did not finish within one minute")


if __name__ == "__main__":
    run(sys.argv[1] if len(sys.argv) > 1 else SANDBOX)
    print("Four lookups and the bulk CSV completed.")
