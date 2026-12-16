import { checkSource } from "../source";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return checkSource(request, false);
}
