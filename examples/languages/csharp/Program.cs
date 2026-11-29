using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

const string sandbox = "https://leadmagic.io/playground/api/sandbox";
var address = (args.FirstOrDefault() ?? sandbox).TrimEnd('/');
var origin = new Uri(address, UriKind.Absolute);
var fixture = origin.Scheme == "http" && origin.IsLoopback && origin.UserInfo == "" &&
              origin.Query == "" && origin.Fragment == "";
Require(address == sandbox || fixture, "Use the public sandbox or a loopback fixture.");

using var handler = new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false };
using var http = new HttpClient(handler)
{
    BaseAddress = new Uri(address + "/"),
    Timeout = TimeSpan.FromSeconds(10),
    MaxResponseContentBufferSize = 1024 * 1024
};

var email = new { email = "ada@example.com" };
var company = new { company_domain = "example.com" };
var validation = await ReadJson("v1/people/email-validation", email);
Require(FieldIs(validation, "email_status", JsonValueKind.String), "Missing validation status.");
var finder = await ReadJson("v1/people/email-finder", new { full_name = "Ada Example", domain = "example.com" });
Require(finder.TryGetProperty("email", out var foundEmail) && foundEmail.ValueKind is JsonValueKind.Null or JsonValueKind.String, "Missing finder result.");
var profile = await ReadJson("v3/companies/search", company);
Require(FieldIs(profile, "companies", JsonValueKind.Array) || FieldIs(profile, "company", JsonValueKind.Object), "Missing company result.");
var funding = await ReadJson("v1/companies/company-funding", company);
Require(FieldIs(funding, "basicInfo", JsonValueKind.Object) && FieldIs(funding, "financialInfo", JsonValueKind.Object), "Missing funding profile.");

var accepted = await ReadJson("bulk/submit", new { product = "email_validation", rows = new[] { email } });
Require(FieldIs(accepted, "jobId", JsonValueKind.String), "Missing job ID.");
var jobId = accepted.GetProperty("jobId").GetString()!;
Require(Regex.IsMatch(jobId, @"\A[A-Za-z0-9_-]{1,180}\z"), "Invalid job ID.");
var jobPath = "bulk/jobs/" + jobId;
using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(60));
while (true)
{
    var job = await ReadJson(jobPath, token: deadline.Token);
    Require(FieldIs(job, "job_id", JsonValueKind.String) && job.GetProperty("job_id").GetString() == jobId, "Unexpected job ID.");
    Require(FieldIs(job, "status", JsonValueKind.String), "Missing job status.");
    var status = job.GetProperty("status").GetString();
    if (status == "completed") break;
    Require(status is "queued" or "pending" or "uploaded" or "processing" or "running", "Job did not complete.");
    await Task.Delay(TimeSpan.FromSeconds(1), deadline.Token);
}
using var download = await Send(jobPath + "/download", null, "text/csv", CancellationToken.None);
Require(download.Content.Headers.ContentType?.MediaType == "text/csv", "Expected CSV.");
using var lines = new StringReader(await download.Content.ReadAsStringAsync());
Require(lines.ReadLine()?.Split(',').Contains("row_index") == true && !string.IsNullOrWhiteSpace(lines.ReadLine()),
        "Expected a CSV header and one result row.");
Console.WriteLine("Four sandbox lookups and the bulk CSV download passed.");

async Task<HttpResponseMessage> Send(string path, object? body, string accept, CancellationToken token)
{
    using var request = new HttpRequestMessage(body is null ? HttpMethod.Get : HttpMethod.Post, path);
    request.Headers.Accept.ParseAdd(accept);
    if (body is not null) request.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
    var response = await http.SendAsync(request, token);
    if (response.StatusCode == HttpStatusCode.OK || (path == "bulk/submit" && response.StatusCode == HttpStatusCode.Accepted))
        return response;
    var status = (int)response.StatusCode;
    response.Dispose();
    throw new HttpRequestException($"Unexpected HTTP {status}");
}

async Task<JsonElement> ReadJson(string path, object? body = null, CancellationToken token = default)
{
    using var response = await Send(path, body, "application/json", token);
    using var json = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(token));
    Require(json.RootElement.ValueKind == JsonValueKind.Object, "Expected a JSON object.");
    return json.RootElement.Clone();
}

static bool FieldIs(JsonElement value, string property, JsonValueKind kind) =>
    value.TryGetProperty(property, out var field) && field.ValueKind == kind;

static void Require(bool condition, string message)
{
    if (!condition) throw new InvalidOperationException(message);
}
