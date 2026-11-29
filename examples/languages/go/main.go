// Run with go run examples/languages/go/main.go [local-fixture-url].
package main

import (
	"bytes"
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strings"
	"time"
)

const sandbox = "https://leadmagic.io/playground/api/sandbox"

type object = map[string]any

type client struct {
	base string
	http *http.Client
}

func (c client) request(ctx context.Context, path string, body object) ([]byte, error) {
	method := http.MethodGet
	var input io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		input, method = bytes.NewReader(encoded), http.MethodPost
	}
	request, err := http.NewRequestWithContext(ctx, method, c.base+path, input)
	if err != nil {
		return nil, err
	}
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	response, err := c.http.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return nil, fmt.Errorf("%s %s returned HTTP %d", method, path, response.StatusCode)
	}
	const maxBytes = 1024 * 1024
	data, err := io.ReadAll(io.LimitReader(response.Body, maxBytes+1))
	if len(data) > maxBytes {
		return nil, errors.New("unexpectedly large sandbox response")
	}
	return data, err
}

func (c client) json(ctx context.Context, path string, body object) (object, error) {
	data, err := c.request(ctx, path, body)
	if err != nil {
		return nil, err
	}
	var result object
	if err := json.Unmarshal(data, &result); err != nil || result == nil {
		return nil, fmt.Errorf("%s returned an invalid JSON object", path)
	}
	return result, nil
}

func run() error {
	base := sandbox
	if len(os.Args) > 1 {
		base = strings.TrimRight(os.Args[1], "/")
	}
	u, err := url.Parse(base)
	if err != nil || u.User != nil || u.RawQuery != "" || u.Fragment != "" ||
		(base != sandbox && (u.Scheme != "http" || !slices.Contains([]string{"localhost", "127.0.0.1", "::1"}, u.Hostname()))) {
		return errors.New("use the hosted sandbox or an HTTP loopback fixture")
	}
	c := client{base, &http.Client{Timeout: 15 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
	ctx := context.Background()
	email := object{"email": "ada@example.com"}
	company := object{"company_domain": "example.com"}
	cases := []struct {
		path  string
		body  object
		valid func(object) bool
	}{
		{"/v1/people/email-validation", email, func(r object) bool {
			status, _ := r["email_status"].(string)
			return slices.Contains([]string{"valid", "invalid", "unknown"}, status)
		}},
		{"/v1/people/email-finder", object{"full_name": "Ada Example", "domain": "example.com"}, func(r object) bool {
			email, exists := r["email"]
			_, isText := email.(string)
			return exists && (email == nil || isText)
		}},
		{"/v3/companies/search", company, func(r object) bool {
			_, list := r["companies"].([]any)
			_, one := r["company"].(map[string]any)
			return list || one
		}},
		{"/v1/companies/company-funding", company, func(r object) bool { _, ok := r["financialInfo"].(map[string]any); return ok }},
	}
	for _, item := range cases {
		r, err := c.json(ctx, item.path, item.body)
		if err != nil {
			return err
		}
		if !item.valid(r) {
			return fmt.Errorf("%s returned an unexpected response", item.path)
		}
	}
	job, err := c.json(ctx, "/bulk/submit", object{"product": "email_validation", "rows": []object{email}})
	if err != nil {
		return err
	}
	id, _ := job["jobId"].(string)
	if !regexp.MustCompile(`^[a-zA-Z0-9_-]{1,180}$`).MatchString(id) {
		return errors.New("invalid job ID")
	}
	path := "/bulk/jobs/" + id
	poll, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	for {
		result, err := c.json(poll, path, nil)
		if err != nil {
			return err
		}
		status, _ := result["status"].(string)
		if status == "completed" {
			break
		}
		if !slices.Contains([]string{"uploaded", "ingesting", "ingested", "pending", "queued", "running", "processing", "pausing", "paused", "finalizing"}, status) {
			return errors.New("job did not reach completion")
		}
		select {
		case <-poll.Done():
			return poll.Err()
		case <-time.After(time.Second):
		}
	}
	data, err := c.request(ctx, path+"/download", nil)
	if err != nil {
		return err
	}
	records, err := csv.NewReader(bytes.NewReader(data)).ReadAll()
	if err != nil || len(records) < 2 || !slices.Contains(records[0], "row_index") {
		return errors.New("invalid job CSV")
	}
	fmt.Println("Four lookups and the sandbox bulk CSV completed.")
	return nil
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
