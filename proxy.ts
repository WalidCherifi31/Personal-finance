import { NextResponse } from "next/server";
import { auth } from "@/auth";

const PUBLIC_PATHS = ["/sign-in", "/sign-up"];

export const proxy = auth((req) => {
  const isPublicPath = PUBLIC_PATHS.some((path) =>
    req.nextUrl.pathname.startsWith(path),
  );

  if (!req.auth && !isPublicPath) {
    return NextResponse.redirect(new URL("/sign-in", req.nextUrl.origin));
  }

  if (req.auth && isPublicPath) {
    return NextResponse.redirect(new URL("/dashboard", req.nextUrl.origin));
  }
});

export const config = {
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico).*)"],
};
