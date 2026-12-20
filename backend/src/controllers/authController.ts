import type { Request, Response } from "express";
import jwt from "jsonwebtoken";
import client from "../config/googleClient.js";
import { env } from "../config/env.js";
import prisma from "../models/prismaClient.js";

function resolveFrontendRedirectBase(stateParam?: unknown): string {
  if (typeof stateParam === "string" && stateParam.startsWith("http")) {
    return stateParam.replace(/\/$/, "");
  }
  return env.frontendUrl.replace(/\/$/, "");
}

export const googleRedirect = (req: Request, res: Response): void => {
  const returnTo = typeof req.query.returnTo === "string" ? req.query.returnTo : undefined;
  const url = client.generateAuthUrl({
    access_type: "offline",
    scope: ["profile", "email"],
    prompt: "consent",
    ...(returnTo ? { state: returnTo } : {}),
  });

  res.redirect(url);
};

export const googleCallback = async (req: Request, res: Response): Promise<void> => {
  const frontendBase = resolveFrontendRedirectBase(req.query.state);

  try {
    const code = typeof req.query.code === "string" ? req.query.code : undefined;

    if (!code) {
      res.redirect(`${frontendBase}/auth-error`);
      return;
    }

    const { tokens } = await client.getToken(code);
    client.setCredentials(tokens);

    if (!tokens.id_token) {
      res.redirect(`${frontendBase}/auth-error`);
      return;
    }

    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: env.googleClientId,
    });

    const payload = ticket.getPayload();

    if (!payload) {
      res.redirect(`${frontendBase}/auth-error`);
      return;
    }

    const { email, name, picture, email_verified, sub: googleId } = payload;

    if (!email || email_verified !== true) {
      res.redirect(`${frontendBase}/auth-error`);
      return;
    }

    // return console.log("User details", payload)

    let user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      user = await prisma.user.create({
        data: {
          email,
          name: name ?? null,
          picture: picture ?? null,
        },
      });
    } else if ((name && user.name !== name) || (picture && user.picture !== picture)) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          name: name ?? user.name,
          picture: picture ?? user.picture,
        },
      });
    }

    const appToken = jwt.sign(
      {
        id: user.id,
        email: user.email,
        name: user.name ?? undefined,
        googleId,
      },
      env.jwtSecret,
      { expiresIn: "7d" }
    );

    res.redirect(`${frontendBase}/success?token=${appToken}`);
  } catch (error) {
    console.error("Google OAuth error:", error);
    res.redirect(`${frontendBase}/auth-error`);
  }
};

export const getCurrentUser = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        picture: true,
        provider: true,
        nairaBalance: true,
        createdAt: true,
      },
    });

    if (!user) {
      res.status(404).json({ success: false, error: "User not found" });
      return;
    }

    res.status(200).json({
      success: true,
      user: {
        ...user,
        nairaBalance: Number(user.nairaBalance),
      },
    });
  } catch (error) {
    console.error("Get current user error:", error);
    res.status(500).json({ success: false, error: "Failed to load user profile" });
  }
};

export const getAllUsers = async (_req: Request, res: Response): Promise<void> => {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        email: true,
        name: true,
        picture: true,
        provider: true,
        createdAt: true,
      },
    });

    res.status(200).json({
      success: true,
      users,
    });
  } catch (error) {
    console.error("Get users error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to fetch users",
    });
  }
};
