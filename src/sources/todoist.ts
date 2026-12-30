import { decodeText, type HttpGet } from "../http";
import type { Source, SourceItem } from "./source";

const API = "https://api.todoist.com/api/v1";

export class TodoistError extends Error {
  constructor(readonly status: number) {
    super(
      status === 401 || status === 403
        ? "Todoist rejected the API token. Check it in the plugin settings."
        : `Todoist request failed (HTTP ${status}).`,
    );
  }
}

export function todoistInbox(get: HttpGet, token: string): Source {
  return { name: "Todoist", idProperty: "todoist_id", fetchItems: () => fetchInboxTasks(get, token) };
}

/** Reads every active task in the Inbox. This module only ever issues GET requests. */
async function fetchInboxTasks(get: HttpGet, token: string): Promise<SourceItem[]> {
  const request = async (path: string): Promise<unknown> => {
    const response = await get(`${API}${path}`, { Authorization: `Bearer ${token}` });
    if (response.status !== 200) throw new TodoistError(response.status);
    return JSON.parse(decodeText(response));
  };

  const user = (await request("/user")) as { inbox_project_id?: string };
  // Without a project ID the task endpoint would return every project.
  if (!user.inbox_project_id) throw new Error("Todoist did not return an Inbox project.");

  const tasks: SourceItem[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ project_id: user.inbox_project_id, limit: "200" });
    if (cursor) query.set("cursor", cursor);
    const page = (await request(`/tasks?${query}`)) as { results: SourceItem[]; next_cursor: string | null };
    for (const { id, content, description } of page.results) {
      tasks.push({ id, content, description: description ?? "" });
    }
    cursor = page.next_cursor;
  } while (cursor);
  return tasks;
}
