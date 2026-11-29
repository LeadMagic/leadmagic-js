import { createValidateEmailHandler } from "leadmagic/next";

// This public demonstration always uses synthetic data.
export const POST = createValidateEmailHandler({ client: { sandbox: true } });
