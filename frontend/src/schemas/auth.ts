import { z } from "zod";

const email = z.string().trim().pipe(z.email("Enter a valid email address"));

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password"),
});
export type LoginValues = z.infer<typeof loginSchema>;

export const nameSchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(100, "Use at most 100 characters"),
});
export type NameValues = z.infer<typeof nameSchema>;

/** The same limits as the API's RegisterDto. */
export const registerSchema = nameSchema
  .extend({
    email,
    password: z
      .string()
      .min(12, "Use at least 12 characters")
      .max(128, "Use at most 128 characters"),
    confirmPassword: z.string(),
  })
  .refine((values) => values.password === values.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match",
  });
export type RegisterValues = z.infer<typeof registerSchema>;
export type RegisterRequest = Omit<RegisterValues, "confirmPassword">;
