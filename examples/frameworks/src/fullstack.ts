import type { RequestHandler } from "@sveltejs/kit";
import type { APIRoute } from "astro";
import { defineEventHandler } from "h3";
import type { LoaderFunction } from "react-router";
import { webLookup } from "./lookup";

// SvelteKit: src/routes/company/+server.ts
export const svelteKitGET = (({ request }: { request: Request }) =>
  webLookup(request)) satisfies RequestHandler;

// Astro: src/pages/api/company.ts. On-demand server output is required.
export const astroGET = (({ request }: { request: Request }) =>
  webLookup(request)) satisfies APIRoute;

// React Router framework mode: the loader of a server resource route.
export const loader: LoaderFunction = ({ request }) => webLookup(request);

// Nuxt/Nitro with H3 v2: server/api/company.get.ts
export const nuxtHandler = defineEventHandler((event) => webLookup(event.req));
