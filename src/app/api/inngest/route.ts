import { serve } from "inngest/next";

import { backgroundFunctions, inngest } from "@/lib/inngest";

export const { GET, POST, PUT } = serve({ client: inngest, functions: backgroundFunctions });
