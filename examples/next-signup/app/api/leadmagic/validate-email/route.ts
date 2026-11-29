import { createValidateEmailHandler } from "@leadmagic/sdk/next";

// This public demonstration always uses synthetic data.
export const POST = createValidateEmailHandler({ client: { sandbox: true } });
