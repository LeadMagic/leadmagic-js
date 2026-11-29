import { handle } from "../../../lib/server";

export const runtime = "nodejs";
export function POST(request: Request) {
  return handle(request, "operator");
}
export const GET = POST;
