import { z } from "zod";

export const APP_NAME = "EZ-Factcheck";

export const healthSchema = z.object({
  ok: z.literal(true),
  name: z.string(),
});
export type Health = z.infer<typeof healthSchema>;
