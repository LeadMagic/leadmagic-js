import "reflect-metadata";
import type { LeadMagicClient } from "@leadmagic/sdk";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { initTRPC } from "@trpc/server";
import { Elysia } from "elysia";
import type {
  Request as ExpressRequest,
  Response as ExpressResponse,
} from "express";
import express from "express";
import Fastify from "fastify";
import { Hono } from "hono";
import { z } from "zod";
import { companyLookup, sandbox, webLookup } from "./lookup";

export function expressApp(client = sandbox) {
  const app = express();
  app.get("/company", async (request, response) => {
    const { body, status } = await companyLookup(request.query.domain, client);
    response.set("Cache-Control", "no-store").status(status).json(body);
  });
  return app;
}

export function fastifyApp(client = sandbox) {
  const app = Fastify();
  app.get<{ Querystring: { domain?: string } }>(
    "/company",
    async (request, reply) => {
      const { body, status } = await companyLookup(
        request.query.domain,
        client
      );
      return reply.header("Cache-Control", "no-store").code(status).send(body);
    }
  );
  return app;
}

export function honoApp(client = sandbox) {
  const app = new Hono();
  return app.get("/company", (c) => webLookup(c.req.raw, client));
}

export function elysiaApp(client = sandbox) {
  return new Elysia().get("/company", ({ request }) =>
    webLookup(request, client)
  );
}

@Module({})
class CompanyModule {}

export async function nestApp(client = sandbox) {
  const app = await NestFactory.create(
    {
      module: CompanyModule,
      providers: [{ provide: "LEADMAGIC", useValue: client }],
    },
    { logger: false }
  );
  const workspace = app.get<LeadMagicClient>("LEADMAGIC");
  app.use(
    "/company",
    async (request: ExpressRequest, response: ExpressResponse) => {
      const { body, status } = await companyLookup(
        request.query.domain,
        workspace
      );
      response.set("Cache-Control", "no-store").status(status).json(body);
    }
  );
  return app;
}

const t = initTRPC.context<{ client: LeadMagicClient }>().create();
export const router = t.router({
  company: t.procedure
    .input(z.object({ domain: z.string().min(1).max(253) }))
    .query(({ input, ctx }) => companyLookup(input.domain, ctx.client)),
});
