// Loaded automatically by SvelteKit because this file exists (SvelteKit 3
// dropped the experimental.instrumentation.server opt-in); the matching
// tracing.server flag lives in vite.config.ts.
// fallow-ignore-file unused-file
import * as Sentry from "@sentry/sveltekit";

Sentry.init({
	dsn: "https://0a0947e58c272d15c7846335bc4d1a20@o4505247956860928.ingest.us.sentry.io/4510386382569479",

	// Without an explicit environment the SDK defaults to "production", so
	// errors from `vite dev` were filed as production.
	environment: import.meta.env.DEV ? "development" : "production",

	tracesSampleRate: 1.0,

	// (enableLogs is gone in Sentry 11; logs are on by default.)

	// This server never set sendDefaultPii, so under Sentry 10 it collected
	// none of this. Sentry 11 flipped the defaults on (user info, cookies,
	// headers, bodies, query params, and GenAI inputs/outputs), which would
	// start shipping visitor data and the prompts and completions passing
	// through /api/concierge and /api/transcribe. Pin the old baseline
	// explicitly instead of inheriting the new one.
	dataCollection: {
		userInfo: false,
		cookies: false,
		httpHeaders: false,
		httpBodies: [],
		urlQueryParams: false,
		genAI: { inputs: false, outputs: false },
	},

	// The MCP transport at /mcp answers a client that leaves out the Accept
	// types it requires with a 406, and reports that refusal through its
	// onerror hook. Sentry's MCP instrumentation records every onerror as an
	// unhandled server error (LJ-WEBSITE-3J: 3 events on 2026-12-06). The
	// client's request was wrong and the server answered correctly, so drop
	// both variants of the message (POST and GET).
	ignoreErrors: [/^Not Acceptable: Client must accept /],

	// uncomment the line below to enable Spotlight (https://spotlightjs.com)
	// spotlight: import.meta.env.DEV,
});
