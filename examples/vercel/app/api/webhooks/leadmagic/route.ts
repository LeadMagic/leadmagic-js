import {
  completionConfig,
  receiveCompletion,
} from "../../../../lib/completions";

export const runtime = "nodejs";

export function POST(request: Request) {
  const config = completionConfig();
  if (!config) {
    return new Response(null, { status: 404 });
  }
  return receiveCompletion(request, config);
}
