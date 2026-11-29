import { handle } from "../../../lib/server";

export const runtime = "nodejs";
export function POST(request: Request) {
  return handle(request, "sandbox");
}
export const GET = POST;
