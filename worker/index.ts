/** Cloudflare Worker entry point for Tracefold. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import {
  parseLlmEnrichmentPayload,
} from "../lib/tracepilot/llm-contract";
import { requestLlmProjectOverview } from "../lib/tracepilot/llm-enrichment";

interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_BASE_URL?: string;
  ANTHROPIC_MODEL?: string;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function handleLlmEnrichment(request: Request, env: Env) {
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) return jsonResponse({ error: "origin_not_allowed" }, 403);
  const declaredLength = Number(request.headers.get("Content-Length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > 128 * 1024) {
    return jsonResponse({ error: "request_too_large" }, 413);
  }
  let value: unknown;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > 128 * 1024) {
      return jsonResponse({ error: "request_too_large" }, 413);
    }
    value = JSON.parse(text);
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400);
  }
  const payload = parseLlmEnrichmentPayload(value);
  if (!payload) return jsonResponse({ error: "invalid_payload" }, 400);
  if (!env.ANTHROPIC_API_KEY) return jsonResponse({ error: "llm_not_configured" }, 503);
  try {
    const overview = await requestLlmProjectOverview(payload, {
      apiKey: env.ANTHROPIC_API_KEY,
      baseUrl: env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com",
      model: env.ANTHROPIC_MODEL ?? "claude-sonnet-4-6",
    });
    return jsonResponse({ overview });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "AbortError";
    return jsonResponse(
      { error: timedOut ? "llm_timeout" : "llm_unavailable" },
      timedOut ? 504 : 502,
    );
  }
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/tracefold/enrich") {
      return handleLlmEnrichment(request, env);
    }

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    return handler.fetch(request, env, ctx);
  },
};

export default worker;
