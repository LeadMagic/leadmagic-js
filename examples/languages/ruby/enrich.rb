# frozen_string_literal: true

require "json"
require "net/http"
require "uri"

base = ARGV.fetch(0, "https://leadmagic.io/playground/api/sandbox").delete_suffix("/")
uri = URI(base)
unless base == "https://leadmagic.io/playground/api/sandbox" ||
       (uri.scheme == "http" && %w[127.0.0.1 localhost ::1].include?(uri.hostname) && !uri.userinfo && !uri.query && !uri.fragment)
  abort "Use the public sandbox or a local test server"
end
request = lambda do |path, payload = nil, csv = false|
  uri = URI(base + path)
  req = payload ? Net::HTTP::Post.new(uri) : Net::HTTP::Get.new(uri)
  if payload
    req["Content-Type"] = "application/json"
    req.body = JSON.generate(payload)
  end
  response = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https",
                             open_timeout: 10, read_timeout: 15) { |http| http.request(req) }
  raise "HTTP #{response.code} on #{path}" unless response.is_a?(Net::HTTPSuccess)
  if csv
    raise "Expected CSV" unless response.content_type == "text/csv"
    response.body
  else
    JSON.parse(response.body)
  end
end

email = { email: "ada@example.com" }
company = { company_domain: "example.com" }
[
  ["/v1/people/email-validation", email, %w[email_status]],
  ["/v1/people/email-finder", { full_name: "Ada Example", domain: "example.com" }, %w[email]],
  ["/v3/companies/search", company, %w[company companies]],
  ["/v1/companies/company-funding", company, %w[financialInfo]]
].each do |path, input, fields|
  result = request.call(path, input)
  raise "Unexpected response for #{path}" unless fields.any? { |name| result.key?(name) }
end

job = request.call("/bulk/submit", { product: "email_validation", rows: [email] }).fetch("jobId")
raise "Invalid job ID" unless job.is_a?(String) && /\A[A-Za-z0-9_-]{1,180}\z/.match?(job)

path = "/bulk/jobs/#{job}"
clock = -> { Process.clock_gettime(Process::CLOCK_MONOTONIC) }
deadline = clock.call + 60
loop do
  raise "Job timed out" if clock.call >= deadline
  state = request.call(path).fetch("status")
  break if state == "completed"
  raise "Job stopped with status #{state}" if %w[failed canceled paused].include?(state)
  sleep 1
end
rows = request.call("#{path}/download", nil, true).lines
raise "Missing CSV rows" unless rows.size >= 2 && rows.first.include?("row_index")
puts "Four lookups and the bulk CSV completed."
