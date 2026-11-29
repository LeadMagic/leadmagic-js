# Working on the LeadMagic SDK

This repository publishes the ESM package `@leadmagic/sdk`. When adding LeadMagic to a customer application, use the [SDK integration skill](skills/leadmagic-sdk/SKILL.md).

## Where to make a change

- Implement `validateEmail`, `findEmail`, `enrichCompany` and `getCompanyFunding` in `packages/leadmagic/src/resources/`. Keep their public mappings and error handling consistent with [the SDK reference](packages/leadmagic/README.md). Preserve the `findCompany` alias when changing `enrichCompany`.
- Update the OpenAPI revision in `scripts/generate-contract.mjs` and run `pnpm contract:generate` when the public wire contract changes. Review the generated diff in `packages/leadmagic/src/resources/wire.ts`.
- Implement queue operations in `packages/leadmagic/src/bulk/`. Preserve the job ID across polling and downloads. A submission can succeed even when its response is lost. Reconcile that case before repeating a write. See the [Bulk Queue guide](docs/bulk.md).
- Keep API keys, signed job URLs and webhook secrets on the server. Verify webhook signatures against the original bytes. Use the keyless Sandbox for integration tests and public examples. See [SECURITY.md](SECURITY.md).
- Keep core code compatible with Node.js 20+, Bun, Deno and Cloudflare Workers. Use Fetch, Web Streams and Web Crypto in shared code. Keep React and Zod optional through their package entry points. Exercise framework-specific behavior in [the framework examples](examples/frameworks/README.md).

## Verify a change

Use the pnpm version pinned in `package.json`. From the repository root, run `pnpm install --frozen-lockfile`, then `pnpm check`. Put a regression test for changed behavior in `packages/leadmagic/test/`.

| Change                                | Additional check                                                                                                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SDK exports, build or published files | After `pnpm check`, run `pnpm test:package npm node` to install the tarball in an empty project and check its runtime and TypeScript imports. CI also exercises pnpm, Yarn, Bun, Deno and workerd.           |
| API contracts or Bulk Queue           | `pnpm contract:check` and `pnpm test:contract` compare against the pinned contract and exercise the public Sandbox.                                                                                          |
| Framework adapters                    | `pnpm -F leadmagic-framework-examples smoke`                                                                                                                                                                 |
| shadcn email field                    | Edit `registry/email-field.tsx`, then run `pnpm registry:build`, `node scripts/build-registry.mjs --check` and `pnpm -F next-signup-example build`.                                                          |
| Vercel playground                     | Run `pnpm --filter leadmagic-vercel-example... build`, start it with `pnpm -F leadmagic-vercel-example start`, then run `node examples/vercel/scripts/smoke.mjs http://127.0.0.1:3334` in a second terminal. |
| HTTP examples in other languages      | Run `python3 scripts/test-language.py python` with the changed language in place of `python`. The [language guide](examples/languages/README.md) lists all nine examples and their toolchains.               |

For changes to the published package, add a changeset with `pnpm changeset`. Releases use GitHub Actions to stage the verified tarball on npm with provenance. A package maintainer approves the staged version with 2FA. See [CONTRIBUTING.md](CONTRIBUTING.md) for the release procedure.
