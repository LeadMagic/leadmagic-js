# Use the SDK with a coding agent

The LeadMagic integration skill gives a coding agent the SDK imports, product names, credential boundaries and recovery steps it needs to add LeadMagic to your application. It works in an existing project with its own instructions and package manager.

## Install the skill in your app

Run this from your application repository and select the agents your team uses. The skills CLI supports project-local installation for tools including Codex, Claude Code, Cursor and GitHub Copilot. [Skills CLI](https://skills.sh/docs/cli)

```sh
npx skills add LeadMagic/leadmagic-sdk --skill leadmagic-sdk
```

To review the instructions before installing, open the [integration skill](../skills/leadmagic-sdk/SKILL.md). SDK 0.4.0 includes the same file at `node_modules/leadmagic/dist/skills/leadmagic-sdk/SKILL.md`. You can point your agent at that file directly.

Install the SDK separately with your app's package manager. If npm has not yet published a version you need, you can try the candidate in your own app. Build the tarball from the SDK checkout.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm -F leadmagic pack --pack-destination "$PWD"
```

Then run `npm install /absolute/path/to/leadmagic-0.4.0.tgz` in your application, using the actual path printed by the pack command. Switch the dependency to the registry version when it is available.

## Give the agent a task

> Add Email Finder to our existing account research route using the LeadMagic SDK. Start in the sandbox. Use the caller’s workspace, return only the fields our UI displays, and test a hit, a miss and a temporary failure.

> Add a bulk company enrichment job to our existing import worker. Save the job ID with the import. Show that a second worker invocation can recover it and retrieve results without submitting the dataset again.

For React or a mobile app, ask the agent to put live enrichment behind an application-owned server endpoint. For Python, Go, Java, C#, PHP, Ruby, Rust, Swift and Kotlin, point it at the [tested HTTP examples](../examples/languages). For Vercel, the [playground](../examples/vercel) shows how to keep public sandbox traffic separate from authenticated operator calls.

If your agent needs to perform lookups itself, LeadMagic also provides an OAuth-enabled MCP server. Connect it to the intended workspace and review the estimated spend before submitting bulk work. [Hosted tools and setup](frameworks.md#hosted-tools-for-ai-clients)

## Work on the SDK repository

Repository contributors use [AGENTS.md](../AGENTS.md). The Claude Code, Gemini CLI and GitHub Copilot instruction files in this repository point to those shared rules. Keep your application's own repository instructions when installing the integration skill.
