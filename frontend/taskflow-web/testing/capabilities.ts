// Explicit HTTP examples shared by Angular and Playwright. No role calculation in the client.
export const viewerAccess = {
  createTask: false,
  editTasks: false,
  receiveTask: false,
  reassignTasks: false,
  manageProject: false,
  manageMembers: false,
  invite: false,
};
export const editorAccess = { ...viewerAccess, createTask: true, editTasks: true };
export const ownerAccess = {
  ...editorAccess,
  receiveTask: true,
  reassignTasks: true,
  manageProject: true,
  manageMembers: true,
  invite: true,
};
export const archivedAccess = {
  ...ownerAccess,
  createTask: false,
  receiveTask: false,
  invite: false,
};
