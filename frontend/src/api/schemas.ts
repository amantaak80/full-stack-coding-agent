import { z } from "zod";
import type { components } from "./schema";

type Api = components["schemas"];

// `satisfies` makes the build fail when a schema and the generated types drift apart.
export const roleSchema = z.enum(["resident", "party", "public_servant"]) satisfies z.ZodType<Api["RoleEnum"]>;
export const categorySchema = z.enum(["roads", "water", "electricity", "waste", "safety", "other"]) satisfies z.ZodType<
  Api["CategoryEnum"]
>;
export const statusSchema = z.enum(["open", "waiting", "resolved"]) satisfies z.ZodType<Api["StatusEnum"]>;

export const userSchema = z.object({ id: z.number(), username: z.string(), role: roleSchema }) satisfies z.ZodType<Api["User"]>;

export const meSchema = z.object({ user: userSchema.nullable() }) satisfies z.ZodType<Api["Me"]>;

export const issueSchema = z.object({
  id: z.number(),
  title: z.string(),
  description: z.string(),
  category: categorySchema,
  location: z.string(),
  status: statusSchema,
  owner: userSchema,
  created_at: z.string(),
  photo_url: z.string().nullable(),
  support_count: z.number(),
  reply_count: z.number(),
  supported_by_me: z.boolean(),
}) satisfies z.ZodType<Api["Issue"]>;

export const replySchema = z.object({
  id: z.number(),
  author: userSchema,
  body: z.string(),
  created_at: z.string(),
}) satisfies z.ZodType<Api["Reply"]>;

export const fixSchema = z.object({
  id: z.number(),
  reporter: userSchema,
  photo_url: z.string().nullable(),
  note: z.string(),
  decision: z.enum(["pending", "approved", "declined"]),
  reason: z.string(),
  created_at: z.string(),
  decided_at: z.string().nullable(),
}) satisfies z.ZodType<Api["FixReport"]>;

export const supportSchema = z.object({
  support_count: z.number(),
  supported_by_me: z.boolean(),
}) satisfies z.ZodType<Api["Support"]>;

export const pageSchema = <T extends z.ZodType>(item: T) =>
  z.object({ count: z.number(), next: z.string().nullable(), previous: z.string().nullable(), results: z.array(item) });

export type Role = z.infer<typeof roleSchema>;
export type Category = z.infer<typeof categorySchema>;
export type Status = z.infer<typeof statusSchema>;
export type User = z.infer<typeof userSchema>;
export type Issue = z.infer<typeof issueSchema>;
export type Reply = z.infer<typeof replySchema>;
export type Fix = z.infer<typeof fixSchema>;
export type Page<T> = { count: number; next: string | null; results: T[] };

// Forms

/** The first message for each field: the most basic problem is listed first. */
export function fieldErrors(error: z.ZodError | undefined): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error?.issues ?? []) errors[String(issue.path[0])] ??= issue.message;
  return errors;
}

const required = (message: string, max: number) => z.string().trim().min(1, message).max(max, `Use ${max} characters or fewer.`);

export const photoSchema = z
  .instanceof(File, { message: "Add a photo." })
  .refine((file) => ["image/jpeg", "image/png", "image/webp"].includes(file.type), "Upload a JPEG, PNG or WebP image.")
  .refine((file) => file.size <= 5 * 1024 * 1024, "The image is larger than 5 MB.");

export const loginForm = z.object({
  username: required("Enter your username.", 150),
  password: z.string().min(1, "Enter your password."),
});

export const signupForm = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Use at least 3 characters.")
    .max(30, "Use 30 characters or fewer.")
    .regex(/^[\p{L}\p{N}_.@+-]+$/u, "Use letters, numbers and . _ - @ + only."),
  password: z.string().min(8, "Use at least 8 characters.").max(128),
  role: z.enum(roleSchema.options, { message: "Choose who you are." }),
});

export const issueForm = z.object({
  title: required("Give the issue a short title.", 120),
  description: required("Describe what is wrong.", 4000),
  category: z.enum(categorySchema.options, { message: "Choose a category." }),
  location: required("Say where it is.", 160),
  photo: photoSchema.optional(),
});

export const fixForm = z.object({ photo: photoSchema, note: z.string().trim().max(500) });
export const replyForm = z.object({ body: required("Write a reply first.", 2000) });
export const declineForm = z.object({ reason: required("Say why you decline.", 500) });
