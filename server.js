/**
 * ITE 109 - Systems Integration and Architecture
 * Final Project: Personal Student Task Manager
 *
 * Zero-dependency Node.js HTTP server that:
 * 1. Serves the static frontend files from ./public on http://localhost:3000
 * 2. Integrates with the third-party DummyJSON Todos REST API
 *    (https://dummyjson.com/todos) for all CRUD operations:
 *      - GET    /api/tasks      -> GET    https://dummyjson.com/todos?limit=12
 *      - POST   /api/tasks      -> POST   https://dummyjson.com/todos/add
 *      - PUT    /api/tasks/:id  -> PUT    https://dummyjson.com/todos/:id
 *      - DELETE /api/tasks/:id  -> DELETE https://dummyjson.com/todos/:id
 */

const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const API_BASE_URL = "https://dummyjson.com/todos";
const DEFAULT_USER_ID = 1; // Single-user personal student mode

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

/**
 * Send a JSON response with the given HTTP status code.
 */
function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

/**
 * Parse a JSON request body safely, rejecting malformed JSON or oversized payloads.
 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) {
        reject(new Error("Request body too large."));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON payload."));
      }
    });
    req.on("error", reject);
  });
}

/**
 * Validate a task title before sending it to the third-party API.
 */
function validateTaskTitle(title) {
  if (typeof title !== "string" || !title.trim()) {
    return "Task title is required and cannot be empty.";
  }
  if (title.trim().length < 2) {
    return "Task title must be at least 2 characters long.";
  }
  if (title.trim().length > 140) {
    return "Task title must be 140 characters or fewer.";
  }
  return null;
}

/**
 * Validate an optional deadline date string (expects YYYY-MM-DD format).
 */
function validateDeadline(deadline) {
  if (deadline === undefined || deadline === null || deadline === "") {
    return null;
  }
  if (typeof deadline !== "string" || Number.isNaN(Date.parse(deadline))) {
    return "Invalid deadline date.";
  }
  return null;
}

/**
 * Validate that a route ID parameter is a positive integer.
 */
function parseTaskId(rawId) {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}

/**
 * Forward a request to DummyJSON and parse its JSON response.
 */
async function callTodosApi(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });

  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, data };
}

/**
 * Handle all /api/tasks CRUD endpoints.
 */
async function handleApiRequest(req, res, pathname) {
  // GET /api/tasks -> Read tasks from DummyJSON
  if (pathname === "/api/tasks" && req.method === "GET") {
    const result = await callTodosApi(`${API_BASE_URL}?limit=12`);
    if (!result.ok) {
      return sendJson(res, 502, {
        error: result.data.message || "Failed to fetch tasks from DummyJSON API.",
      });
    }
    return sendJson(res, 200, {
      tasks: result.data.todos || [],
      source: API_BASE_URL,
    });
  }

  // POST /api/tasks -> Create a new task via DummyJSON
  if (pathname === "/api/tasks" && req.method === "POST") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }

    const validationError = validateTaskTitle(body.todo);
    if (validationError) {
      return sendJson(res, 400, { error: validationError });
    }

    const deadlineError = validateDeadline(body.deadline);
    if (deadlineError) {
      return sendJson(res, 400, { error: deadlineError });
    }
    const cleanDeadline = body.deadline ? body.deadline.trim() : null;

    const payload = {
      todo: body.todo.trim(),
      completed: Boolean(body.completed),
      userId: DEFAULT_USER_ID,
    };

    const result = await callTodosApi(`${API_BASE_URL}/add`, {
      method: "POST",
      body: JSON.stringify(payload),
    });

    if (!result.ok) {
      return sendJson(res, 502, {
        error: result.data.message || "Failed to create task in DummyJSON API.",
      });
    }

    return sendJson(res, 201, {
      task: { ...result.data, deadline: cleanDeadline },
      message: "Task created via DummyJSON POST /todos/add.",
    });
  }

  // Match /api/tasks/:id for PUT and DELETE
  const idMatch = pathname.match(/^\/api\/tasks\/([^/]+)$/);
  if (idMatch) {
    const taskId = parseTaskId(idMatch[1]);
    if (!taskId) {
      return sendJson(res, 400, { error: "Invalid task ID. Must be a positive integer." });
    }

    // PUT /api/tasks/:id -> Update an existing task
    if (req.method === "PUT") {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }

      const updatePayload = {};
      if (body.todo !== undefined) {
        const validationError = validateTaskTitle(body.todo);
        if (validationError) {
          return sendJson(res, 400, { error: validationError });
        }
        updatePayload.todo = body.todo.trim();
      }
      if (body.completed !== undefined) {
        updatePayload.completed = Boolean(body.completed);
      }

      let hasDeadlineUpdate = false;
      let cleanDeadline = null;
      if (body.deadline !== undefined) {
        const deadlineError = validateDeadline(body.deadline);
        if (deadlineError) {
          return sendJson(res, 400, { error: deadlineError });
        }
        hasDeadlineUpdate = true;
        cleanDeadline = body.deadline ? body.deadline.trim() : null;
      }

      if (Object.keys(updatePayload).length === 0 && !hasDeadlineUpdate) {
        return sendJson(res, 400, {
          error: "Provide at least 'todo', 'completed', or 'deadline' to update.",
        });
      }

      const apiBody = Object.keys(updatePayload).length > 0 ? updatePayload : { completed: false };
      const result = await callTodosApi(`${API_BASE_URL}/${taskId}`, {
        method: "PUT",
        body: JSON.stringify(apiBody),
      });

      const deadlinePatch = hasDeadlineUpdate ? { deadline: cleanDeadline } : {};

      // DummyJSON simulates POST by returning an ID (e.g. 255) that is not persisted
      // on their server. If a user edits a newly created session task, reflect the
      // simulated update cleanly instead of failing with 404.
      if (result.status === 404 && taskId > 254) {
        return sendJson(res, 200, {
          task: { id: taskId, userId: DEFAULT_USER_ID, ...updatePayload, ...deadlinePatch },
          simulatedLocal: true,
          message: "Updated simulated session task.",
        });
      }

      if (!result.ok) {
        return sendJson(res, result.status, {
          error: result.data.message || "Failed to update task in DummyJSON API.",
        });
      }

      return sendJson(res, 200, {
        task: { ...result.data, ...deadlinePatch },
        message: `Task #${taskId} updated via DummyJSON PUT /todos/${taskId}.`,
      });
    }

    // DELETE /api/tasks/:id -> Delete a task
    if (req.method === "DELETE") {
      const result = await callTodosApi(`${API_BASE_URL}/${taskId}`, {
        method: "DELETE",
      });

      if (result.status === 404 && taskId > 254) {
        return sendJson(res, 200, {
          task: { id: taskId, isDeleted: true },
          simulatedLocal: true,
          message: "Deleted simulated session task.",
        });
      }

      if (!result.ok) {
        return sendJson(res, result.status, {
          error: result.data.message || "Failed to delete task in DummyJSON API.",
        });
      }

      return sendJson(res, 200, {
        task: result.data,
        message: `Task #${taskId} deleted via DummyJSON DELETE /todos/${taskId}.`,
      });
    }
  }

  return sendJson(res, 404, { error: "API route not found." });
}

/**
 * Serve static frontend files from ./public safely (preventing path traversal).
 */
function serveStaticFile(res, pathname) {
  const safePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const fullPath = path.resolve(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    return res.end("Forbidden");
  }

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      return res.end("Not Found");
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApiRequest(req, res, url.pathname);
    } else {
      serveStaticFile(res, url.pathname);
    }
  } catch (err) {
    console.error("Unexpected server error:", err);
    sendJson(res, 500, { error: "Internal server error while contacting API." });
  }
});

server.listen(PORT, () => {
  console.log(`Student Task Manager running at http://localhost:${PORT}`);
  console.log(`Integrated with DummyJSON API: ${API_BASE_URL}`);
});
