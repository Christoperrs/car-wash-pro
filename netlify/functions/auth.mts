import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import {
  clearSessionCookie,
  getAdminSession,
  setSessionCookie,
  signSession,
  verifyPassword,
} from "./lib/auth.mts";

const db = getDatabase();

export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  const action = url.pathname.split("/").pop();

  if (req.method === "GET" && action === "me") {
    const session = getAdminSession(context);
    if (!session) {
      return Response.json({ user: null }, { status: 401 });
    }
    return Response.json({
      user: { id: session.userId, email: session.email, name: session.name },
    });
  }

  if (req.method === "POST" && action === "login") {
    try {
      const body = (await req.json()) as { email?: string; password?: string };
      const email = body.email?.trim().toLowerCase();
      const password = body.password ?? "";

      if (!email || !password) {
        return Response.json({ error: "Email and password are required" }, { status: 400 });
      }

      const rows = await db.sql<{
        id: number;
        email: string;
        name: string;
        password_hash: string;
      }>`SELECT id, email, name, password_hash FROM admin_users WHERE LOWER(email) = ${email} LIMIT 1`;

      const user = rows[0];
      if (!user || !verifyPassword(password, user.password_hash)) {
        return Response.json({ error: "Invalid email or password" }, { status: 401 });
      }

      const token = signSession({
        userId: user.id,
        email: user.email,
        name: user.name,
      });
      setSessionCookie(context, token);

      return Response.json({
        user: { id: user.id, email: user.email, name: user.name },
      });
    } catch (err) {
      console.error("Login error:", err);
      return Response.json({ error: "Authentication failed" }, { status: 500 });
    }
  }

  if (req.method === "POST" && action === "logout") {
    clearSessionCookie(context);
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Not found" }, { status: 404 });
};

export const config: Config = {
  path: ["/api/auth/login", "/api/auth/logout", "/api/auth/me"],
};
