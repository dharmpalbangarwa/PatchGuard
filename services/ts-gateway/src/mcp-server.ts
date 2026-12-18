import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../../target-fintech-app");

function resolveSafePath(relPath: string): string {
  const cleaned = relPath.replace(/^\/+/, "");
  const full = path.resolve(REPO_ROOT, cleaned);
  if (!full.startsWith(REPO_ROOT)) {
    throw new Error(`Security policy blocked path traversal outside target repo: ${relPath}`);
  }
  const base = path.basename(full).toLowerCase();
  if (base.startsWith(".env") || base.includes("secret") || full.includes(".git")) {
    throw new Error(`Security policy blocked sensitive file access: ${relPath}`);
  }
  return full;
}

function walkFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "__pycache__" || entry.name === ".pytest_cache") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, acc);
    } else {
      acc.push(path.relative(REPO_ROOT, full).replace(/\\/g, "/"));
    }
  }
  return acc;
}

const server = new McpServer({
  name: "patchguard-codebase-mcp",
  version: "1.0.0",
});

server.registerTool(
  "list_repo_files",
  {
    description: "List all non-hidden source and test files in the target FinTech repository.",
    inputSchema: {},
  },
  async () => {
    const files = walkFiles(REPO_ROOT);
    return {
      content: [{ type: "text", text: JSON.stringify({ repo: "target-fintech-app", files }, null, 2) }],
    };
  }
);

server.registerTool(
  "read_repo_file",
  {
    description: "Read a file inside target-fintech-app with line numbers (strictly read-only).",
    inputSchema: {
      rel_path: z.string().describe("Relative path like 'app/ledger.py' or 'app/auth.py'"),
    },
  },
  async ({ rel_path }) => {
    try {
      const full = resolveSafePath(rel_path);
      if (!fs.existsSync(full)) {
        return { content: [{ type: "text", text: `File not found: ${rel_path}` }], isError: true };
      }
      const lines = fs.readFileSync(full, "utf-8").split(/\r?\n/);
      const numbered = lines.map((ln, idx) => `${String(idx + 1).padStart(3, " ")} | ${ln}`).join("\n");
      return { content: [{ type: "text", text: numbered }] };
    } catch (err) {
      return { content: [{ type: "text", text: String(err) }], isError: true };
    }
  }
);

server.registerTool(
  "search_symbol",
  {
    description: "Search for callers, definitions, and references of a symbol across target-fintech-app.",
    inputSchema: {
      symbol: z.string().min(2).describe("Function, method, or class name to locate"),
    },
  },
  async ({ symbol }) => {
    const files = walkFiles(REPO_ROOT);
    const hits: Array<{ file: string; line: number; text: string }> = [];
    for (const rel of files) {
      const lines = fs.readFileSync(path.join(REPO_ROOT, rel), "utf-8").split(/\r?\n/);
      lines.forEach((ln, idx) => {
        if (ln.includes(symbol)) {
          hits.push({ file: rel, line: idx + 1, text: ln.trim() });
        }
      });
    }
    return {
      content: [{ type: "text", text: JSON.stringify({ symbol, count: hits.length, hits: hits.slice(0, 40) }, null, 2) }],
    };
  }
);

server.registerTool(
  "git_file_history",
  {
    description: "Inspect recent git commit metadata for a specific file in target-fintech-app.",
    inputSchema: {
      rel_path: z.string().describe("Relative file path inside target-fintech-app"),
    },
  },
  async ({ rel_path }) => {
    try {
      resolveSafePath(rel_path);
      const out = execFileSync("git", ["log", "-n", "5", "--oneline", "--", rel_path], {
        cwd: REPO_ROOT,
        encoding: "utf-8",
      });
      return { content: [{ type: "text", text: out.trim() || "No commits found" }] };
    } catch (err) {
      return { content: [{ type: "text", text: String(err) }], isError: true };
    }
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("MCP server fatal error:", err);
  process.exit(1);
});