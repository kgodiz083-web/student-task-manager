/**
 * Frontend controller for the Personal Student Task Manager.
 * Communicates with our Node.js backend (/api/tasks), which integrates
 * with the DummyJSON Todos REST API.
 */

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const state = {
  tasks: [],
  filter: "all",
  loading: false,
  notifiedIds: new Set(),
};

const els = {
  createForm: document.getElementById("createForm"),
  taskInput: document.getElementById("taskInput"),
  deadlineInput: document.getElementById("deadlineInput"),
  addBtn: document.getElementById("addBtn"),
  taskList: document.getElementById("taskList"),
  emptyState: document.getElementById("emptyState"),
  loadingIndicator: document.getElementById("loadingIndicator"),
  feedbackBanner: document.getElementById("feedbackBanner"),
  reminderBanner: document.getElementById("reminderBanner"),
  totalCount: document.getElementById("totalCount"),
  pendingCount: document.getElementById("pendingCount"),
  completedCount: document.getElementById("completedCount"),
  filterBtns: document.querySelectorAll(".filter-btn"),
  editModal: document.getElementById("editModal"),
  editForm: document.getElementById("editForm"),
  editTaskId: document.getElementById("editTaskId"),
  editTaskInput: document.getElementById("editTaskInput"),
  editDeadlineInput: document.getElementById("editDeadlineInput"),
  editCompletedInput: document.getElementById("editCompletedInput"),
  cancelEditBtn: document.getElementById("cancelEditBtn"),
};

/**
 * Show a temporary success or error banner.
 */
function showFeedback(message, type = "success") {
  els.feedbackBanner.textContent = message;
  els.feedbackBanner.className = `feedback ${type}`;
}

function clearFeedback() {
  els.feedbackBanner.className = "feedback hidden";
  els.feedbackBanner.textContent = "";
}

function setLoading(isLoading) {
  state.loading = isLoading;
  els.loadingIndicator.classList.toggle("hidden", !isLoading);
  els.addBtn.disabled = isLoading;
}

/**
 * Shared fetch wrapper that handles JSON parsing and error messages.
 */
async function apiRequest(endpoint, options = {}) {
  const response = await fetch(endpoint, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || `Request failed with status ${response.status}`);
  }
  return data;
}

/**
 * Parse a YYYY-MM-DD string as a local midnight Date (avoids UTC timezone shift).
 */
function parseLocalDate(value) {
  if (!value) return null;
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const [, year, month, day] = match;
  return new Date(Number(year), Number(month) - 1, Number(day));
}

/**
 * Format a YYYY-MM-DD string into a readable date (e.g., "Dec 12, 2026").
 */
function formatDeadline(value) {
  const date = parseLocalDate(value);
  if (!date) return value || "";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Return calendar days remaining until deadline (0 = today, 1 = tomorrow, < 0 = overdue).
 */
function getDaysUntilDeadline(task) {
  if (!task.deadline || task.completed) return null;
  const due = parseLocalDate(task.deadline);
  if (!due) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due.getTime() - today.getTime()) / ONE_DAY_MS);
}

/**
 * Return true if a pending task is past its deadline date.
 */
function isOverdue(task) {
  const days = getDaysUntilDeadline(task);
  return days !== null && days < 0;
}

/**
 * Return true if a pending task is due today or tomorrow (within 1 day).
 */
function isDueSoon(task) {
  const days = getDaysUntilDeadline(task);
  return days !== null && (days === 0 || days === 1);
}

/**
 * Format remaining days label ("due today" or "due tomorrow").
 */
function formatDaysLabel(days) {
  return days === 0 ? "due today" : "due tomorrow";
}

/**
 * Update the 1-day deadline reminder banner and send browser notifications.
 */
function checkDeadlines() {
  const dueSoonTasks = state.tasks.filter(isDueSoon);

  if (dueSoonTasks.length === 0) {
    els.reminderBanner.classList.add("hidden");
    els.reminderBanner.innerHTML = "";
    return;
  }

  els.reminderBanner.innerHTML = "";
  const bodyDiv = document.createElement("div");
  bodyDiv.className = "reminder-body";

  if (dueSoonTasks.length === 1) {
    const task = dueSoonTasks[0];
    const titleSpan = document.createElement("span");
    titleSpan.textContent = `⏰ Reminder: "${task.todo}" (${formatDaysLabel(getDaysUntilDeadline(task))})`;
    bodyDiv.appendChild(titleSpan);
  } else {
    const headingSpan = document.createElement("span");
    headingSpan.textContent = `⏰ Reminder: ${dueSoonTasks.length} tasks due soon:`;
    const ul = document.createElement("ul");
    ul.className = "reminder-list";

    for (const task of dueSoonTasks) {
      const li = document.createElement("li");
      li.textContent = `"${task.todo}" — ${formatDaysLabel(getDaysUntilDeadline(task))}`;
      ul.appendChild(li);
    }

    bodyDiv.append(headingSpan, ul);
  }

  els.reminderBanner.appendChild(bodyDiv);

  if ("Notification" in window && Notification.permission === "default") {
    const permBtn = document.createElement("button");
    permBtn.type = "button";
    permBtn.className = "btn btn-secondary btn-sm";
    permBtn.textContent = "Enable Desktop Alerts";
    permBtn.addEventListener("click", async () => {
      const result = await Notification.requestPermission();
      if (result === "granted") {
        checkDeadlines();
      }
    });
    els.reminderBanner.appendChild(permBtn);
  }

  els.reminderBanner.classList.remove("hidden");

  if ("Notification" in window && Notification.permission === "granted") {
    for (const task of dueSoonTasks) {
      if (!state.notifiedIds.has(task.id)) {
        state.notifiedIds.add(task.id);
        new Notification("Task Deadline Reminder", {
          body: `"${task.todo}" is ${formatDaysLabel(getDaysUntilDeadline(task))}.`,
        });
      }
    }
  }
}

/**
 * Render summary counters and filtered task list.
 */
function render() {
  const total = state.tasks.length;
  const completed = state.tasks.filter((t) => t.completed).length;
  const pending = total - completed;

  els.totalCount.textContent = total;
  els.pendingCount.textContent = pending;
  els.completedCount.textContent = completed;

  const filtered = state.tasks.filter((task) => {
    if (state.filter === "pending") return !task.completed;
    if (state.filter === "completed") return task.completed;
    return true;
  });

  els.taskList.innerHTML = "";
  if (state.tasks.length === 0) {
    els.emptyState.textContent = "No tasks yet. Add your first task above!";
  } else {
    els.emptyState.textContent = "No tasks match this filter.";
  }
  els.emptyState.classList.toggle("hidden", filtered.length > 0);

  for (const task of filtered) {
    const li = document.createElement("li");
    li.className = `task-item ${task.completed ? "completed" : ""}`;

    const main = document.createElement("div");
    main.className = "task-main";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "task-checkbox";
    checkbox.checked = Boolean(task.completed);
    checkbox.ariaLabel = `Mark "${task.todo}" as ${task.completed ? "pending" : "completed"}`;
    checkbox.addEventListener("change", () => toggleTaskStatus(task));

    const info = document.createElement("div");
    info.className = "task-info";

    const textSpan = document.createElement("span");
    textSpan.className = "task-text";
    textSpan.textContent = task.todo;
    info.appendChild(textSpan);

    if (task.deadline) {
      const deadlineSpan = document.createElement("span");
      const overdue = isOverdue(task);
      const dueSoon = isDueSoon(task);
      deadlineSpan.className = `task-deadline ${overdue ? "overdue" : dueSoon ? "due-soon" : ""}`;
      if (overdue) {
        deadlineSpan.textContent = `Overdue: ${formatDeadline(task.deadline)}`;
      } else if (dueSoon) {
        const label = getDaysUntilDeadline(task) === 0 ? "Due today" : "Due tomorrow";
        deadlineSpan.textContent = `${label}: ${formatDeadline(task.deadline)}`;
      } else {
        deadlineSpan.textContent = `Due: ${formatDeadline(task.deadline)}`;
      }
      info.appendChild(deadlineSpan);
    }

    main.append(checkbox, info);

    const actions = document.createElement("div");
    actions.className = "task-actions";

    const badge = document.createElement("span");
    badge.className = `status-badge ${task.completed ? "done" : "pending"}`;
    badge.textContent = task.completed ? "Done" : "Pending";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-secondary btn-sm";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => openEditModal(task));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn-danger btn-sm";
    deleteBtn.textContent = "Delete";
    deleteBtn.addEventListener("click", () => deleteTask(task));

    actions.append(badge, editBtn, deleteBtn);
    li.append(main, actions);
    els.taskList.appendChild(li);
  }

  checkDeadlines();
}

/**
 * READ: Load tasks from GET /api/tasks.
 */
async function loadTasks() {
  setLoading(true);
  clearFeedback();
  try {
    const data = await apiRequest("/api/tasks");
    state.tasks = data.tasks;
    render();
  } catch (err) {
    showFeedback(err.message, "error");
  } finally {
    setLoading(false);
  }
}

/**
 * CREATE: Add a new task via POST /api/tasks.
 */
async function handleCreateTask(event) {
  event.preventDefault();
  const title = els.taskInput.value.trim();
  const deadline = els.deadlineInput.value || null;

  setLoading(true);
  clearFeedback();
  try {
    const data = await apiRequest("/api/tasks", {
      method: "POST",
      body: JSON.stringify({ todo: title, completed: false, deadline }),
    });
    state.tasks.unshift({
      ...data.task,
      deadline: data.task.deadline !== undefined ? data.task.deadline : deadline,
    });
    els.createForm.reset();
    render();
    showFeedback(`Added task: "${data.task.todo}"`, "success");
  } catch (err) {
    showFeedback(err.message, "error");
  } finally {
    setLoading(false);
  }
}

/**
 * UPDATE (quick toggle): Toggle completed status via PUT /api/tasks/:id.
 */
async function toggleTaskStatus(task) {
  setLoading(true);
  clearFeedback();
  try {
    const data = await apiRequest(`/api/tasks/${task.id}`, {
      method: "PUT",
      body: JSON.stringify({ completed: !task.completed }),
    });
    state.tasks = state.tasks.map((t) =>
      t.id === task.id ? { ...t, completed: data.task.completed } : t
    );
    render();
    showFeedback(
      `Task #${task.id} marked as ${data.task.completed ? "Completed" : "Pending"}.`,
      "success"
    );
  } catch (err) {
    render(); // Revert checkbox if request failed
    showFeedback(err.message, "error");
  } finally {
    setLoading(false);
  }
}

/**
 * Open Edit Modal with selected task values.
 */
function openEditModal(task) {
  els.editTaskId.value = task.id;
  els.editTaskInput.value = task.todo;
  els.editDeadlineInput.value = task.deadline || "";
  els.editCompletedInput.checked = Boolean(task.completed);
  els.editModal.classList.remove("hidden");
  els.editTaskInput.focus();
}

function closeEditModal() {
  els.editModal.classList.add("hidden");
}

/**
 * UPDATE (full edit): Save edited task via PUT /api/tasks/:id.
 */
async function handleEditTask(event) {
  event.preventDefault();
  const id = Number(els.editTaskId.value);
  const todo = els.editTaskInput.value.trim();
  const deadline = els.editDeadlineInput.value || null;
  const completed = els.editCompletedInput.checked;

  setLoading(true);
  clearFeedback();
  try {
    const data = await apiRequest(`/api/tasks/${id}`, {
      method: "PUT",
      body: JSON.stringify({ todo, completed, deadline }),
    });
    state.tasks = state.tasks.map((t) =>
      t.id === id
        ? {
            ...t,
            todo: data.task.todo,
            completed: data.task.completed,
            deadline: data.task.deadline !== undefined ? data.task.deadline : deadline,
          }
        : t
    );
    closeEditModal();
    render();
    showFeedback(`Updated task #${id}.`, "success");
  } catch (err) {
    showFeedback(err.message, "error");
  } finally {
    setLoading(false);
  }
}

/**
 * DELETE: Remove task via DELETE /api/tasks/:id.
 */
async function deleteTask(task) {
  setLoading(true);
  clearFeedback();
  try {
    await apiRequest(`/api/tasks/${task.id}`, { method: "DELETE" });
    state.tasks = state.tasks.filter((t) => t.id !== task.id);
    render();
    showFeedback(`Deleted task #${task.id}.`, "success");
  } catch (err) {
    showFeedback(err.message, "error");
  } finally {
    setLoading(false);
  }
}

// Event listeners
els.createForm.addEventListener("submit", handleCreateTask);
els.editForm.addEventListener("submit", handleEditTask);
els.cancelEditBtn.addEventListener("click", closeEditModal);
els.editModal.querySelector(".modal-backdrop").addEventListener("click", closeEditModal);

els.filterBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    els.filterBtns.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.filter = btn.dataset.filter;
    render();
  });
});

// Start with an empty task list so tasks are added manually
render();

// Re-check 1-day deadline reminders every 30 seconds
setInterval(() => {
  if (state.tasks.some((t) => t.deadline && !t.completed)) {
    render();
  }
}, 30000);
