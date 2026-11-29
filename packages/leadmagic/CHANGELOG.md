# @leadmagic/sdk

## 0.4.0

First release under the `@leadmagic/sdk` name. Applications migrating from `leadmagic@0.4.0` can keep their API calls and change the package import prefix.

### Minor Changes

- 2620fee: Add work email finding, company enrichment and funding lookups, typed bulk jobs, webhook verification, React-free form helpers and optional Zod schemas. Existing validation, company lookup and form imports continue to work.
  
  Harden server-side credential handling, form limits, webhook verification, and queue recovery. The package includes the MIT license and the repository includes tested HTTP examples for nine additional languages.

- Include a project-local integration skill for coding agents. Handle interrupted or normally closed bulk progress streams and exercise all four lookup methods from the packed SDK.

## 0.2.1

### Patch Changes

- b147f83: The README links to creating an API key.

## 0.2.0

### Minor Changes

- 140e759: `useEmailValidation` takes options in the style of TanStack Query: `enabled`, `staleTime`, `retry`, `retryDelay`, `timeoutMs`, `headers`, `queryFn`, `shouldValidate`, `onSuccess`, `onError`, `onSettled` and `validateOn: "manual"`. It also returns `data`, `error`, `isChecking`, `isDeliverable`, `isUndeliverable` and `isUnknown`.
  
  New in `leadmagic/react`: `LeadMagicProvider` sets options once and lets fields share answers, `checkEmail` is the plain request function, and `emailValidationQueryOptions` plugs the check into TanStack Query.
  
  The route handler adds `skip`, `failOpen` and `verificationPolicy`.
  
  An answer is now reused for 10 minutes by default (`staleTime`) instead of for as long as the field is mounted.
  
  Three input checks no longer use patterns that could run slowly on very long text.

## 0.1.1

### Patch Changes

- No functional change. This is the first version released through npm staged publishing, where a maintainer approves each release before it can be installed.

## 0.1.0

### Minor Changes

- First release: `validateEmail`, `findCompany` and `getCredits`; `createValidateEmailHandler` for Next.js; `useEmailValidation` for React; Sandbox mode. The form route caps checks per visitor and in total; the key is sent over https only and never follows a redirect.
