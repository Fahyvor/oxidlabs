import type { Request, Response } from "express";
import { nanoid } from "nanoid";
import { env } from "../config/env.js";
import prisma from "../models/prismaClient.js";

export const shortenUrl = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const body = req.body as {
      url?: string;
      originalUrl?: string;
      shortenedUrl?: string;
      customSlug?: string;
    };

    const originalUrl = (body.url || body.originalUrl || "").trim();
    const shortCode = (body.shortenedUrl || body.customSlug || nanoid(7)).trim();

    if (!originalUrl) {
      res.status(400).json({ error: "URL is required" });
      return;
    }

    const exists = await prisma.url.findUnique({
      where: { shortCode },
    });

    if (exists) {
      res.status(400).json({
        error: "Short code already exists, please choose another",
      });
      return;
    }

    const newUrl = await prisma.url.create({
      data: {
        originalUrl,
        shortCode,
        userId: req.user?.id ?? null,
      },
    });

    const publicBase = (env.frontendUrl || env.baseUrl).replace(/\/$/, "");
    const shortUrl = `${publicBase}/${newUrl.shortCode}`;

    res.status(200).json({
      message: "URL shortened successfully",
      shortUrl,
      shortCode: newUrl.shortCode,
      originalUrl: newUrl.originalUrl,
    });
  } catch (error) {
    console.error("Shorten URL error:", error);
    res.status(500).json({ error: "Server error" });
  }
};

export const redirectUrl = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = typeof req.params.code === "string" ? req.params.code : "";

    if (!code) {
      res.status(400).json({ error: "Invalid code" });
      return;
    }

    const urlRecord = await prisma.url.findUnique({
      where: { shortCode: code },
    });

    if (!urlRecord) {
      res.status(404).json({ error: "URL not found" });
      return;
    }

    res.status(200).json({
      originalUrl: urlRecord.originalUrl,
    });
  } catch (error) {
    console.error("Redirect Error:", error);
    res.status(500).json({ error: "Server error" });
  }
};
