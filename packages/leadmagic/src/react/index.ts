export {
  type CheckEmailOptions,
  checkEmail,
  EmailCheckError,
  type EmailValidationQueryOptions,
  type EmailValidationResult,
  emailValidationQueryOptions,
  type RequestHeaders,
} from "../forms/check-email";
export type { EmailVerdict } from "../resources/email";
export {
  type EmailValidationDefaults,
  LeadMagicProvider,
  type LeadMagicProviderProps,
} from "./provider";
export {
  type EmailFieldStatus,
  type EmailInputProps,
  type UseEmailValidation,
  type UseEmailValidationOptions,
  useEmailValidation,
} from "./use-email-validation";
