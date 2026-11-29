use reqwest::{Url, blocking::Client, redirect::Policy};
use serde_json::{Value, json};
use std::{
    env,
    error::Error,
    io::Read,
    thread,
    time::{Duration, Instant},
};

const SANDBOX: &str = "https://leadmagic.io/playground/api/sandbox";
type Result<T> = std::result::Result<T, Box<dyn Error>>;

struct Sandbox {
    http: Client,
    base: String,
}

impl Sandbox {
    fn request(&self, path: &str, body: Option<Value>, timeout: Duration) -> Result<Vec<u8>> {
        let url = format!("{}{path}", self.base);
        let request = match body {
            Some(value) => self.http.post(url).json(&value),
            None => self.http.get(url),
        };
        let response = request.timeout(timeout).send()?;
        if !response.status().is_success() {
            return Err(format!("{path} returned HTTP {}", response.status()).into());
        }
        const LIMIT: usize = 1024 * 1024;
        let mut bytes = Vec::new();
        response.take((LIMIT + 1) as u64).read_to_end(&mut bytes)?;
        if bytes.len() > LIMIT {
            return Err("unexpectedly large sandbox response".into());
        }
        Ok(bytes)
    }

    fn json(&self, path: &str, body: Option<Value>, timeout: Duration) -> Result<Value> {
        let value: Value = serde_json::from_slice(&self.request(path, body, timeout)?)?;
        if !value.is_object() {
            return Err(format!("expected JSON object at {path}").into());
        }
        Ok(value)
    }
}

fn main() -> Result<()> {
    let argument = env::args().nth(1).unwrap_or_else(|| SANDBOX.into());
    let base = argument.trim_end_matches('/');
    let url = Url::parse(base)?;
    let loopback = url.scheme() == "http"
        && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(base == SANDBOX || loopback)
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("use the hosted sandbox or an HTTP loopback fixture".into());
    }
    let timeout = Duration::from_secs(15);
    let api = Sandbox {
        http: Client::builder().redirect(Policy::none()).build()?,
        base: base.into(),
    };
    let email = json!({"email":"ada@example.com"});
    let company = json!({"company_domain":"example.com"});
    let validation = api.json("/v1/people/email-validation", Some(email.clone()), timeout)?;
    if !matches!(
        validation["email_status"].as_str(),
        Some("valid" | "invalid" | "unknown")
    ) {
        return Err("unexpected email validation response".into());
    }
    let finder = api.json(
        "/v1/people/email-finder",
        Some(json!({"full_name":"Ada Example","domain":"example.com"})),
        timeout,
    )?;
    if !matches!(finder.get("email"), Some(Value::String(_) | Value::Null)) {
        return Err("unexpected finder response".into());
    }
    let enrichment = api.json("/v3/companies/search", Some(company.clone()), timeout)?;
    if !(enrichment["companies"].is_array() || enrichment["company"].is_object()) {
        return Err("unexpected enrichment response".into());
    }
    let funding = api.json("/v1/companies/company-funding", Some(company), timeout)?;
    if !funding["financialInfo"].is_object() {
        return Err("unexpected funding response".into());
    }

    let job = api.json(
        "/bulk/submit",
        Some(json!({"product":"email_validation","rows":[email]})),
        timeout,
    )?;
    let id = job["jobId"].as_str().ok_or("missing job ID")?;
    if id.is_empty()
        || id.len() > 180
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("invalid job ID".into());
    }
    let path = format!("/bulk/jobs/{id}");
    let deadline = Instant::now() + Duration::from_secs(60);
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err("job wait timed out".into());
        }
        let job = api.json(&path, None, timeout.min(remaining))?;
        match job["status"].as_str() {
            Some("completed") => break,
            Some(
                "uploaded" | "ingesting" | "ingested" | "pending" | "queued" | "running"
                | "processing" | "pausing" | "paused" | "finalizing",
            ) => thread::sleep(
                Duration::from_secs(1).min(deadline.saturating_duration_since(Instant::now())),
            ),
            _ => return Err("job did not reach completion".into()),
        }
    }
    let csv = String::from_utf8(api.request(&format!("{path}/download"), None, timeout)?)?;
    let mut lines = csv.lines();
    let has_index = lines.next().is_some_and(|header| {
        header
            .split(',')
            .any(|f| f.trim_matches('"') == "row_index")
    });
    if !has_index || !lines.any(|line| !line.is_empty()) {
        return Err("invalid job CSV".into());
    }
    println!("Four lookups and the sandbox bulk CSV completed.");
    Ok(())
}
