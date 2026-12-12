#!/usr/bin/env node
/**
 * YashMind MCP server. Claude talks to it over stdio; it forwards each tool call
 * to the YashMind tab open on this computer over a local WebSocket. Nothing is
 * stored here: the drawing stays in the browser.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { WebSocketServer } from "ws";

const PORTS = [47800, 47801, 47802, 47803, 47804];
// only YashMind itself may connect
const ORIGIN =
  /^(https:\/\/yashvadje\.github\.io|http:\/\/(localhost|127\.0\.0\.1):\d+)$/;

let board = null;
const pending = new Map();
let nextId = 0;

const listen = (port) =>
  new Promise((resolve, reject) => {
    const sockets = new WebSocketServer({
      host: "127.0.0.1",
      port,
      verifyClient: ({ origin }) => ORIGIN.test(origin ?? ""),
    });
    sockets.once("listening", () => resolve(sockets));
    sockets.once("error", reject);
  });

const start = async () => {
  for (const port of PORTS) {
    try {
      const sockets = await listen(port);
      sockets.on("connection", (socket) => {
        // work goes to the tab the user looked at last
        board ??= socket;
        socket.on("message", (data) => {
          const { type, id, result, error } = JSON.parse(data);
          if (type === "active") {
            board = socket;
            return;
          }
          const call = pending.get(id);
          if (call) {
            pending.delete(id);
            error ? call.reject(new Error(error)) : call.resolve(result);
          }
        });
        socket.on("close", () => {
          if (board === socket) {
            board = [...sockets.clients].at(-1) ?? null;
          }
        });
      });
      return;
    } catch {
      // taken by another Claude session: try the next one
    }
  }
  console.error("YashMind: no free port between 47800 and 47804");
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ask = async (command, args) => {
  // an open tab looks for new servers every few seconds
  for (let i = 0; !board && i < 20; i++) {
    await sleep(500);
  }
  if (!board) {
    throw new Error(
      "YashMind is not connected. On this computer, open https://yashvadje.github.io/yashmind/, click Claude in the tool bar on the right, then 'Link Claude on this computer'. Then try again.",
    );
  }
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    board.send(JSON.stringify({ id, command, args }));
    setTimeout(() => {
      if (pending.delete(id)) {
        reject(new Error("YashMind did not answer. Reload the tab and retry."));
      }
    }, 20000);
  });
};

const string = (description) => ({ type: "string", description });
const TASK = {
  type: "string",
  enum: ["todo", "done", "none"],
  description: "Shows a checkbox on the topic",
};
const ICON = {
  type: "string",
  enum: ["⭐", "❗", "❓", "💡", "✅", "❌", "🔥", "📌", "🎯", "⚠️"],
};
const TOPICS = { type: "array", items: { $ref: "#/$defs/topic" } };
const $defs = {
  topic: {
    type: "object",
    properties: {
      text: string("Short topic title"),
      task: TASK,
      icon: ICON,
      note: string("Longer detail, kept on the topic"),
      children: TOPICS,
    },
    required: ["text"],
  },
};
const object = (properties, required = []) => ({
  type: "object",
  properties,
  required,
});

const TOOLS = [
  {
    name: "get_board",
    description:
      "Read the user's YashMind whiteboard: every mind map as an indented outline with topic ids, plus other text. Call before changing existing topics.",
    inputSchema: object({}),
    annotations: { readOnlyHint: true },
  },
  {
    name: "create_mind_map",
    description:
      "Draw a new mind map on the user's board, beside what is already there. For a scattered to-do list: group related items into branches, keep titles short, and set task on actionable items.",
    inputSchema: {
      ...object(
        {
          title: string("Central topic"),
          topics: TOPICS,
          layout: {
            type: "string",
            enum: ["horizontal", "down", "radial", "list", "free"],
          },
        },
        ["title", "topics"],
      ),
      $defs,
    },
  },
  {
    name: "add_topics",
    description: "Add subtopics under an existing mind map topic.",
    inputSchema: {
      ...object({ parent: string("Topic id or its text"), topics: TOPICS }, [
        "parent",
        "topics",
      ]),
      $defs,
    },
  },
  {
    name: "update_topic",
    description:
      "Rename a topic, tick or untick its task, or set its note or icon.",
    inputSchema: object(
      {
        topic: string("Topic id or its text"),
        text: string("New title"),
        task: TASK,
        note: string("New note; empty removes it"),
        icon: ICON,
      },
      ["topic"],
    ),
  },
  {
    name: "remove_topic",
    description:
      "Delete a topic and everything below it. Only when the user asks.",
    inputSchema: object({ topic: string("Topic id or its text") }, ["topic"]),
    annotations: { destructiveHint: true },
  },
  {
    name: "add_board",
    description:
      "Draw columns of cards, such as a to-do / doing / done or priority board.",
    inputSchema: object(
      {
        columns: {
          type: "array",
          items: object(
            {
              title: string("Column title"),
              cards: { type: "array", items: { type: "string" } },
            },
            ["title", "cards"],
          ),
        },
      },
      ["columns"],
    ),
  },
  {
    name: "add_diagram",
    description:
      "Draw a flowchart or process diagram from shapes and the arrows between them; layout is automatic.",
    inputSchema: object(
      {
        nodes: {
          type: "array",
          items: object(
            {
              id: string("Your own short id"),
              label: string("Text in the shape"),
              shape: {
                type: "string",
                enum: ["rectangle", "ellipse", "diamond"],
              },
            },
            ["id", "label"],
          ),
        },
        edges: {
          type: "array",
          items: object(
            {
              from: string("Node id"),
              to: string("Node id"),
              label: string("Text on the arrow"),
            },
            ["from", "to"],
          ),
        },
        direction: { type: "string", enum: ["down", "right"] },
      },
      ["nodes"],
    ),
  },
];

const server = new Server(
  { name: "yashmind", version: "1.0.0" },
  {
    capabilities: { tools: {} },
    instructions:
      "YashMind is the user's own whiteboard. These tools draw on the board open in their browser; each call is one undo step (Ctrl+Z).",
  },
);
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOLS,
}));
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  try {
    if (!TOOLS.some((tool) => tool.name === params.name)) {
      throw new Error(`Unknown tool ${params.name}`);
    }
    const result = await ask(params.name, params.arguments ?? {});
    return { content: [{ type: "text", text: result }] };
  } catch (error) {
    return {
      content: [{ type: "text", text: error.message }],
      isError: true,
    };
  }
});

await start();
await server.connect(new StdioServerTransport());
// leave when Claude does
process.stdin.on("close", () => process.exit(0));
