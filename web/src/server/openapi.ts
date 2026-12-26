import { API_RATE_LIMIT_PER_MINUTE, IDEMPOTENCY_TTL_HOURS } from "./api-keys";
import { SIGNATURE_TOLERANCE_SECONDS, WEBHOOK_EVENT_TYPES } from "./webhooks";
import { WEBHOOK_MAX_ATTEMPTS } from "./worker";

const error = (description: string) => ({
  description,
  content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
});

const ticketResponse = (description: string) => ({
  description,
  content: { "application/json": { schema: { $ref: "#/components/schemas/Ticket" } } },
});

const transitionResponse = {
  description: "The ticket after the change. `changed` is false when it was already in that state.",
  content: { "application/json": { schema: { $ref: "#/components/schemas/TicketChange" } } },
};

const common = {
  "401": error("Missing or invalid API key. The same answer for every bad key."),
  "429": {
    description: `More than ${API_RATE_LIMIT_PER_MINUTE} requests in the current minute.`,
    headers: { "Retry-After": { description: "Seconds until the next window.", schema: { type: "integer" } } },
    content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
  },
  "500": error("Unexpected error. The message carries a request id to give to support."),
};

const ticketIdParam = {
  name: "id",
  in: "path",
  required: true,
  description: "Ticket id returned when the ticket was created.",
  schema: { type: "string", format: "uuid" },
};

/** OpenAPI 3.1 description of the POS API, served at /api/v1/openapi.json. */
export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "Nidaa POS API",
    version: "1.0.0",
    description: [
      "Create a ticket when the order is placed, then mark it ready: the customer's phone rings.",
      "",
      "**Authentication.** Every request sends `Authorization: Bearer <key>`. The owner creates keys in the dashboard",
      "(API keys page); a key is shown once. A key is either limited to one branch or covers every branch, and is",
      "either live (`nd_live_…`) or test (`nd_test_…`). Test keys create test tickets: they never ring a phone, never",
      "show on the shop's screens, use their own order numbers, and cannot see or change live tickets.",
      "",
      `**Rate limit.** ${API_RATE_LIMIT_PER_MINUTE} requests per key per minute. Responses carry RateLimit-Limit,`,
      "RateLimit-Remaining and RateLimit-Reset; a 429 carries Retry-After in seconds.",
      "",
      "**Retries.** Send an `Idempotency-Key` header (for example your own order id) when creating a ticket. A retry",
      `with the same key within ${IDEMPOTENCY_TTL_HOURS} hours returns the first response (with Idempotent-Replayed:`,
      "true) instead of creating a second ticket. Status changes are safe to repeat as they are.",
      "",
      "**Errors.** Every error has the body `{ \"error\": { \"code\", \"message\", \"fields\"? } }`. Invalid input is a 400",
      "that names each field.",
      "",
      "**Webhooks.** The owner adds an https URL in the dashboard and receives a signing secret (`whsec_…`) once. We POST",
      `an event when a ticket is ${WEBHOOK_EVENT_TYPES.map((t) => "`" + t + "`").join(", ")}. Test endpoints receive test tickets only.`,
      "Verify every request before trusting it: take the raw body and the `Nidaa-Signature` header",
      "(`t=<unix seconds>,v1=<hex>`), compute HMAC-SHA256 with the secret over `<t>.<raw body>`, compare with v1 in",
      `constant time, and refuse it if t is more than ${SIGNATURE_TOLERANCE_SECONDS} seconds from now. Answer 2xx within 10 seconds;`,
      `anything else is retried with growing delays (${WEBHOOK_MAX_ATTEMPTS} attempts over about 11 hours). Delivery is at least once:`,
      "ignore an event whose `Nidaa-Event-Id` you already handled. Redirects are not followed.",
    ].join("\n"),
  },
  servers: [{ url: "/api/v1" }],
  security: [{ bearerAuth: [] }],
  paths: {
    "/branches": {
      get: {
        operationId: "listBranches",
        summary: "Branches this key may use",
        responses: {
          "200": {
            description: "The key's branch, or every branch for an establishment-wide key.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["data"],
                  properties: { data: { type: "array", items: { $ref: "#/components/schemas/Branch" } } },
                },
              },
            },
          },
          ...common,
        },
      },
    },
    "/tickets": {
      get: {
        operationId: "listPlacedOrders",
        summary: "Online orders waiting to be accepted",
        description: "Oldest first, up to 100, with their items. Webhooks (ticket.placed) save you from polling.",
        responses: {
          "200": {
            description: "The orders this key may see.",
            content: {
              "application/json": {
                schema: { type: "object", required: ["data"], properties: { data: { type: "array", items: { $ref: "#/components/schemas/Ticket" } } } },
              },
            },
          },
          ...common,
        },
      },
      post: {
        operationId: "createTicket",
        summary: "Create a ticket",
        parameters: [
          {
            name: "Idempotency-Key",
            in: "header",
            required: false,
            description: "1 to 200 visible ASCII characters. Recommended: a retry never creates a second ticket.",
            schema: { type: "string", maxLength: 200 },
          },
        ],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/NewTicket" } } },
        },
        responses: {
          "201": ticketResponse("Created, or the first response replayed for a repeated Idempotency-Key."),
          "400": error("Invalid input; `fields` names each problem. Also: branch_id missing for a multi-branch key."),
          "403": error("The key is limited to another branch."),
          "409": error("This order number is already in use today in this branch."),
          "422": error("The Idempotency-Key was already used with a different request."),
          ...common,
        },
      },
    },
    "/tickets/{id}": {
      get: {
        operationId: "getTicket",
        summary: "Get a ticket",
        parameters: [ticketIdParam],
        responses: { "200": ticketResponse("The ticket."), "404": error("No such ticket for this key."), ...common },
      },
    },
    "/tickets/{id}/accept": {
      post: {
        operationId: "acceptTicket",
        summary: "Accept an online order",
        description: "Moves an order from placed to waiting. To refuse it, cancel it. Calling it again changes nothing.",
        parameters: [ticketIdParam],
        responses: {
          "200": transitionResponse,
          "404": error("No such ticket for this key."),
          "409": error("The order was cancelled."),
          ...common,
        },
      },
    },
    "/tickets/{id}/ready": {
      post: {
        operationId: "markReady",
        summary: "Mark ready: the customer's phone rings",
        parameters: [ticketIdParam],
        responses: {
          "200": transitionResponse,
          "404": error("No such ticket for this key."),
          "409": error("The ticket was cancelled."),
          ...common,
        },
      },
    },
    "/tickets/{id}/handed-over": {
      post: {
        operationId: "markHandedOver",
        summary: "The customer collected the order",
        description:
          "Allowed from waiting, ready or seen. From waiting (the customer was already at the counter) no ready ring is sent and ready_at stays null. Calling it again changes nothing.",
        parameters: [ticketIdParam],
        responses: {
          "200": transitionResponse,
          "404": error("No such ticket for this key."),
          "409": error("The ticket was cancelled."),
          ...common,
        },
      },
    },
    "/tickets/{id}/cancel": {
      post: {
        operationId: "cancelTicket",
        summary: "Cancel a ticket",
        parameters: [ticketIdParam],
        responses: {
          "200": transitionResponse,
          "404": error("No such ticket for this key."),
          "409": error("The order was already handed over."),
          ...common,
        },
      },
    },
    "/tickets/ready-by-number": {
      post: {
        operationId: "markReadyByNumber",
        summary: "Mark today's ticket with this order number ready",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["number"],
                properties: {
                  branch_id: { type: "string", format: "uuid", description: "Required for a multi-branch key." },
                  number: { $ref: "#/components/schemas/OrderNumber" },
                },
              },
            },
          },
        },
        responses: {
          "200": transitionResponse,
          "400": error("Invalid input."),
          "403": error("The key is limited to another branch."),
          "404": error("No ticket with this number today."),
          "409": error("The ticket was cancelled."),
          ...common,
        },
      },
    },
  },
  webhooks: Object.fromEntries(
    WEBHOOK_EVENT_TYPES.map((type) => [
      type,
      {
        post: {
          operationId: `webhook_${type.replace(".", "_")}`,
          summary: `Sent when a ticket becomes ${type.split(".")[1].replace("_", " ")}`,
          security: [],
          parameters: [
            {
              name: "Nidaa-Signature",
              in: "header",
              required: true,
              description: "t=<unix seconds>,v1=<hex HMAC-SHA256>",
              schema: { type: "string" },
            },
            {
              name: "Nidaa-Event-Id",
              in: "header",
              required: true,
              description: "Same as the body id; use it to ignore repeats.",
              schema: { type: "string", format: "uuid" },
            },
            { name: "Nidaa-Event-Type", in: "header", required: true, schema: { type: "string", enum: [type] } },
          ],
          requestBody: {
            required: true,
            content: { "application/json": { schema: { $ref: "#/components/schemas/WebhookEvent" } } },
          },
          responses: { "2XX": { description: "Received. Any other answer is retried." } },
        },
      },
    ]),
  ),
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        description: "An API key from the dashboard: nd_live_… or nd_test_…",
      },
    },
    schemas: {
      OrderNumber: {
        type: "string",
        pattern: "^[A-Za-z0-9-]{1,10}$",
        description: "The number the customer hears or sees, unique per branch per business day.",
        examples: ["42", "A-17"],
      },
      NewTicket: {
        type: "object",
        additionalProperties: false,
        required: ["number"],
        properties: {
          branch_id: { type: "string", format: "uuid", description: "Required for a multi-branch key." },
          number: { $ref: "#/components/schemas/OrderNumber" },
          customer_name: { type: ["string", "null"], maxLength: 60 },
          note: { type: ["string", "null"], maxLength: 200 },
          external_ref: { type: ["string", "null"], maxLength: 100, description: "Your own order id." },
          total: { type: ["string", "null"], pattern: "^\\d{1,6}(\\.\\d{1,2})?$", description: "Order total in riyals, as text. Used for points and sales reports.", examples: ["25.50"] },
        },
      },
      Ticket: {
        type: "object",
        required: ["id", "branch_id", "number", "status", "customer_url", "test", "created_at"],
        properties: {
          id: { type: "string", format: "uuid" },
          branch_id: { type: "string", format: "uuid" },
          number: { type: "string" },
          status: { type: "string", enum: ["placed", "waiting", "ready", "seen", "handed_over", "cancelled"] },
          customer_name: { type: ["string", "null"] },
          note: { type: ["string", "null"] },
          external_ref: { type: ["string", "null"] },
          customer_url: {
            type: "string",
            format: "uri",
            description: "The customer's page. Print it as a QR code on the receipt.",
          },
          test: { type: "boolean", description: "Created with a test key." },
          created_at: { type: "string", format: "date-time" },
          ready_at: { type: ["string", "null"], format: "date-time" },
          seen_at: { type: ["string", "null"], format: "date-time", description: "When the customer opened the ring." },
          coming_at: {
            type: ["string", "null"],
            format: "date-time",
            description: "When the customer tapped \"on my way\" after the ring.",
          },
          handed_over_at: { type: ["string", "null"], format: "date-time" },
          cancelled_at: { type: ["string", "null"], format: "date-time" },
          source: { type: "string", enum: ["shop", "online"], description: "online: placed by the customer from the menu page." },
          order_type: { type: "string", enum: ["pickup", "table", "car"] },
          table: { type: ["string", "null"] },
          car_details: { type: ["string", "null"] },
          wanted_at: { type: ["string", "null"], format: "date-time" },
          arrived_at: { type: ["string", "null"], format: "date-time", description: "The customer is outside, in the car." },
          subtotal: { type: ["string", "null"], description: "Riyals as text." },
          discount: { type: "string" },
          total: { type: ["string", "null"] },
          promo_code: { type: ["string", "null"] },
          paid_with: { type: ["string", "null"], enum: ["cash", "card", "online", null] },
          items: {
            type: "array",
            description: "What was ordered. Returned by getTicket and listPlacedOrders only.",
            items: {
              type: "object",
              required: ["name_ar", "unit_price", "quantity", "options"],
              properties: {
                name_ar: { type: "string" },
                name_en: { type: ["string", "null"] },
                options: { type: "array", items: { type: "string" } },
                unit_price: { type: "string" },
                quantity: { type: "integer" },
              },
            },
          },
        },
      },
      TicketChange: {
        allOf: [
          { $ref: "#/components/schemas/Ticket" },
          { type: "object", required: ["changed"], properties: { changed: { type: "boolean" } } },
        ],
      },
      WebhookEvent: {
        type: "object",
        required: ["id", "type", "created_at", "data"],
        properties: {
          id: { type: "string", format: "uuid" },
          type: { type: "string", enum: [...WEBHOOK_EVENT_TYPES] },
          created_at: { type: "string", format: "date-time" },
          data: {
            type: "object",
            required: ["ticket"],
            properties: {
              ticket: {
                type: "object",
                description: "The ticket after the change. Customer name and note are not sent.",
                properties: {
                  id: { type: "string", format: "uuid" },
                  branch_id: { type: "string", format: "uuid" },
                  number: { type: "string" },
                  status: { type: "string", enum: ["placed", "waiting", "ready", "seen", "handed_over", "cancelled"] },
                  external_ref: { type: ["string", "null"] },
                  test: { type: "boolean" },
                  created_at: { type: "string", format: "date-time" },
                  ready_at: { type: ["string", "null"], format: "date-time" },
                  seen_at: { type: ["string", "null"], format: "date-time" },
                  handed_over_at: { type: ["string", "null"], format: "date-time" },
                  cancelled_at: { type: ["string", "null"], format: "date-time" },
                },
              },
            },
          },
        },
      },
      Branch: {
        type: "object",
        required: ["id", "name"],
        properties: { id: { type: "string", format: "uuid" }, name: { type: "string" } },
      },
      Error: {
        type: "object",
        required: ["error"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message"],
            properties: {
              code: { type: "string", examples: ["unauthorized", "invalid_request", "number_taken"] },
              message: { type: "string" },
              fields: {
                type: "array",
                items: {
                  type: "object",
                  required: ["field", "message"],
                  properties: { field: { type: "string" }, message: { type: "string" } },
                },
              },
            },
          },
        },
      },
    },
  },
} as const;
