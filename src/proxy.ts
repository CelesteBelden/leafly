import { NextResponse, type NextRequest } from "next/server";
import { isOwnerRequest } from "@/server/owner-check";

export function proxy(request: NextRequest) {
  if (!isOwnerRequest(request.headers.get("host"))) {
    return new NextResponse("Forbidden", { status: 403 });
  }
  return NextResponse.next();
}
