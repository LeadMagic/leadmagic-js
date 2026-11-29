# Contributing

Thanks for helping improve the LeadMagic SDK. Bug reports and pull requests are welcome.

- **Bugs and ideas:** open an [issue](https://github.com/LeadMagic/leadmagic-sdk/issues). Include the SDK version, your runtime and the `requestId` from the error if you have one.
- **Security problems:** follow [SECURITY.md](SECURITY.md). Please do not open a public issue.
- **Account or billing questions:** use the [Help Center](https://leadmagic.io/help).

## Set up

You need Node.js 20 or later and [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm check            # lint, typecheck, tests, build and package checks
pnpm test:contract    # the SDK against the public Sandbox (needs the network)
pnpm -F next-signup-example dev
```

The unit tests use local fixtures. Start the keyless four-product playground with `pnpm build` and `pnpm -F leadmagic-vercel-example dev`. The signup form runs entirely in the keyless Sandbox. Run `pnpm test:package npm node` after building to check a clean tarball install.

The four lookup routes and their wire inputs come from a pinned LeadMagic OpenAPI revision. To adopt a contract change, update the revision in `scripts/generate-contract.mjs`, run `pnpm contract:generate` and review the diff. CI verifies the generated file with `pnpm contract:check`.

## Send a change

1. Create a branch and make your change. Add or update a test with it.
2. Run `pnpm check`.
3. If the change affects the published package, run `pnpm changeset` and describe it in one or two sentences. That text becomes the changelog entry.
4. Open a pull request.

After changing `registry/email-field.tsx`, run `pnpm registry:build` so the example and `public/r/email-field.json` stay in step.

## Releases

Merge the version pull request that GitHub Actions opens when changesets reach `main`. The release workflow installs the packed tarball in a clean project, stages those same bytes on npm with provenance, and tags the release commit. A package maintainer then opens **Staged Packages** on npm and approves the version with 2FA. Verify the public version with `npm view @leadmagic/sdk@latest version`.

To start the workflow manually, run `pnpm release` with an authenticated GitHub CLI. It dispatches the workflow on `main`. To retry a failed job, select **Re-run failed jobs** on the existing run.

To allow a package maintainer’s npm token as a fallback for one run, store it as the `NPM_TOKEN` secret in the `npm` GitHub deployment environment and run:

```sh
gh workflow run release.yml --repo LeadMagic/leadmagic-sdk --ref main -f use_npm_token=true
```

The staging step checks the token’s npm account, then stages the verified tarball with provenance. The account needs write access to `@leadmagic/sdk`. Pushes and standard manual runs use trusted publishing.

If npm rejects staging with `E401`, a maintainer of the `@leadmagic/sdk` npm package can check **Settings → Trusted publishing**. The stage-only GitHub Actions connection uses organization `LeadMagic`, repository `leadmagic-sdk`, workflow filename `release.yml`, and environment `npm`. [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)
