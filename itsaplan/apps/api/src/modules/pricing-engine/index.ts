import { Elysia } from 'elysia';
import { authContext } from '#shared/auth-context';
import { requireUser } from '#shared/access';
import { commonErrors, errors } from '#shared/responses';
import { getProjectByKey } from '#modules/projects/service';
import {
  AccessResponse,
  AiResponse,
  CreatedResponse,
  SavedResponse,
  SessionResponse,
  aiBody,
  createBody,
  pricingParams,
  saveQuoteBody,
  saveSetupBody,
  sessionQuery,
} from './model';
import {
  askClaude,
  canUsePricing,
  createFromQuote,
  openSession,
  requirePricingWorkspace,
  saveQuote,
  saveSetup,
} from './service';

// Pricing engine (Zescorp, pricing-engine.patch). Who may use it is in service.ts.
// Not exposed as MCP tools: the setup holds salaries.
export const pricingEngineRoutes = new Elysia({
  name: 'pricing-engine',
  detail: { tags: ['Pricing engine'] },
})
  .use(authContext)

  // Whether to show the Pricing engine buttons. Never fails for a signed-in user.
  .get(
    '/pricing-engine/projects/:projectKey/access',
    async ({ params, user }) => {
      const ws = await getProjectByKey(params.projectKey);
      return { allowed: ws ? await canUsePricing(requireUser(user).id, ws) : false };
    },
    {
      params: pricingParams,
      response: { 200: AccessResponse, ...errors(401) },
      detail: { summary: 'Whether you may open the Pricing engine in this workspace' },
    },
  )

  .get(
    '/pricing-engine/projects/:projectKey/session',
    async ({ params, query, user }) => {
      const me = requireUser(user).id;
      const ws = await requirePricingWorkspace(me, params.projectKey);
      return openSession(me, ws, query.issueId);
    },
    {
      params: pricingParams,
      query: sessionQuery,
      response: { 200: SessionResponse, ...commonErrors },
      detail: {
        summary: 'Open the Pricing engine',
        description:
          "The engine page, the team's studio setup and a quote: the card's when issueId is " +
          'given, otherwise your own draft.',
      },
    },
  )

  .put(
    '/pricing-engine/projects/:projectKey/setup',
    async ({ params, body, user }) => {
      const me = requireUser(user).id;
      const ws = await requirePricingWorkspace(me, params.projectKey);
      return saveSetup(me, ws, body.data, body.version);
    },
    {
      params: pricingParams,
      body: saveSetupBody,
      response: { 200: SavedResponse, ...commonErrors, ...errors(409, 413) },
      detail: {
        summary: "Save the team's studio setup",
        description: 'version is the one the save was made from; 409 when someone saved since.',
      },
    },
  )

  .put(
    '/pricing-engine/projects/:projectKey/quote',
    async ({ params, body, user }) => {
      const me = requireUser(user).id;
      const ws = await requirePricingWorkspace(me, params.projectKey);
      return saveQuote(me, ws, body.issueId, body.data, body.version);
    },
    {
      params: pricingParams,
      body: saveQuoteBody,
      response: { 200: SavedResponse, ...commonErrors, ...errors(409, 413) },
      detail: { summary: "Save a card's quote, or your draft (issueId null)" },
    },
  )

  .post(
    '/pricing-engine/projects/:projectKey/create',
    async ({ params, body, user, set }) => {
      const me = requireUser(user).id;
      const ws = await requirePricingWorkspace(me, params.projectKey);
      set.status = 201;
      return createFromQuote(me, ws, body);
    },
    {
      params: pricingParams,
      body: createBody,
      response: { 201: CreatedResponse, ...commonErrors, ...errors(409, 413) },
      detail: {
        summary: 'Create a project from a quote',
        description:
          'Without issueId: a new "Project" work item in targetProjectKey (default: this ' +
          'workspace) with one subtask per task, and the draft becomes its quote. With ' +
          'issueId: adds the tasks to that card as subtasks, skipping titles it already has.',
      },
    },
  )

  .post(
    '/pricing-engine/projects/:projectKey/ai',
    async ({ params, body, user }) => {
      await requirePricingWorkspace(requireUser(user).id, params.projectKey);
      return { json: await askClaude(body.prompt) };
    },
    {
      params: pricingParams,
      body: aiBody,
      response: { 200: AiResponse, ...commonErrors, ...errors(502, 503) },
      detail: { summary: "Ask Claude for the engine's AI buttons" },
    },
  );
